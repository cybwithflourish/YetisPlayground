// SPDX-License-Identifier: GPL-3.0-only

import { WebContainer, type FileSystemTree, type WebContainerProcess } from '@webcontainer/api';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import './style.css';
import { readHandoff } from './handoff-store';
import {
  RUNNER_PROTOCOL_VERSION,
  commandsFor,
  fileDelta,
  isAllowedOrigin,
  isRunnerMessage,
  nodeRoots,
  parseAllowedOrigins,
  safePath,
  type NodeRoot,
  type RunnerFileMap,
  type RunnerMessage,
  type RunnerState,
} from './protocol';

type UiState = RunnerState | 'idle';

const allowedOrigins = parseAllowedOrigins(import.meta.env.VITE_ALLOWED_ORIGINS);
const session = new URLSearchParams(location.hash.slice(1)).get('session') ?? '';
const app = document.getElementById('app') as HTMLDivElement;

// Folders never copied back to yp. on sync.
const SYNC_SKIP = /(^|\/)(node_modules|\.git|dist|build|\.next|\.astro|\.turbo|\.vercel|\.cache|out|coverage)(\/|$)/;
const SYNC_MAX_BYTES = 512 * 1024;

const STATE_LABEL: Record<UiState, string> = {
  idle: 'Ready',
  booting: 'Starting Node',
  installing: 'Installing',
  starting: 'Starting dev server',
  running: 'Running',
  stopped: 'Stopped',
  error: 'Error',
};

let parentOrigin: string | null = null;
let relayChannel: BroadcastChannel | null = null;
let projectName = 'Project';
let files: RunnerFileMap = {};
let root: NodeRoot | null = null;
let container: WebContainer | null = null;
let devProcess: WebContainerProcess | null = null;
let installed = false;
let busy = false;
let state: UiState = 'idle';
let previewUrl: string | null = null;
let lastError: string | null = null;
let outputTerm: Terminal | null = null;
let shellTerm: Terminal | null = null;
const fits: FitAddon[] = [];

// ---------- tiny DOM helper ----------

function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: (Node | string | null | false)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
    else if (key === 'className') el.className = String(value);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children) if (child !== null && child !== false) el.append(child);
  return el;
}

// ---------- messaging ----------

function connectRelay() {
  if (relayChannel || !session || typeof BroadcastChannel === 'undefined') return;
  relayChannel = new BroadcastChannel('yp-runner:' + session);
  relayChannel.addEventListener('message', (event: MessageEvent) => {
    const data: unknown = event.data;
    if (!isRunnerMessage(data) || data.session !== session) return;
    if (data.type === 'yp:runner:file-update') {
      void applyUpdate(data.upserts, data.deletes);
    }
  });
}

function post(message: RunnerMessage) {
  if (relayChannel) {
    try {
      relayChannel.postMessage(message);
    } catch {
      // Channel closed.
    }
  }
  if (!window.opener || !parentOrigin) return;
  (window.opener as Window).postMessage(message, parentOrigin);
}

function setState(next: UiState, detail?: string) {
  state = next;
  lastError = next === 'error' ? detail ?? 'Something went wrong.' : null;
  if (next !== 'idle') post({ type: 'yp:runner:status', version: RUNNER_PROTOCOL_VERSION, session, state: next, detail });
  renderTopbar();
}

function announceReady() {
  // Only a matching targetOrigin delivers, so the opener only ever receives it if it is allowed.
  for (const origin of allowedOrigins) {
    try {
      (window.opener as Window).postMessage({ type: 'yp:runner:ready', version: RUNNER_PROTOCOL_VERSION, session }, origin);
    } catch {
      // Opener navigated away.
    }
  }
}

window.addEventListener('message', (event: MessageEvent) => {
  if (!window.opener || event.source !== window.opener) return;
  if (!isAllowedOrigin(event.origin, allowedOrigins)) return;
  if (parentOrigin && event.origin !== parentOrigin) return;
  const data: unknown = event.data;
  if (!isRunnerMessage(data) || data.session !== session) return;
  if (data.type === 'yp:runner:load') {
    if (parentOrigin) return; // One project per runner tab.
    parentOrigin = event.origin;
    loadProject(data.name, data.files, data.root);
  } else if (data.type === 'yp:runner:file-update') {
    void applyUpdate(data.upserts, data.deletes);
  }
});

// ---------- project ----------

function loadProject(name: string, incoming: RunnerFileMap, preferredRoot?: string) {
  projectName = name || 'Project';
  files = { ...incoming };
  document.title = projectName + ' - yp. runner';
  const roots = nodeRoots(files);
  if (roots.length === 0) {
    renderEmpty();
    return;
  }
  const preset = preferredRoot !== undefined ? roots.find((item) => item.dir === preferredRoot) : undefined;
  const startable = roots.filter((item) => item.devScript);
  if (preset) {
    root = preset;
  } else if (roots.length === 1 || startable.length <= 1) {
    root = startable[0] ?? roots[0];
  } else {
    renderRootPicker(roots);
    return;
  }
  void startWorkspace();
}

function toTree(map: RunnerFileMap): FileSystemTree {
  const tree: FileSystemTree = {};
  for (const [path, contents] of Object.entries(map)) {
    if (!safePath(path)) continue;
    const parts = path.split('/');
    let node = tree;
    for (const part of parts.slice(0, -1)) {
      const existing = node[part];
      if (!existing || !('directory' in existing)) node[part] = { directory: {} };
      node = (node[part] as { directory: FileSystemTree }).directory;
    }
    node[parts[parts.length - 1]] = { file: { contents } };
  }
  return tree;
}

async function applyUpdate(upserts: RunnerFileMap, deletes: string[]) {
  for (const [path, text] of Object.entries(upserts)) files[path] = text;
  for (const path of deletes) delete files[path];
  if (!container) return;
  try {
    for (const [path, text] of Object.entries(upserts)) {
      const dir = path.split('/').slice(0, -1).join('/');
      if (dir) await container.fs.mkdir(dir, { recursive: true });
      await container.fs.writeFile(path, text);
    }
    for (const path of deletes) await container.fs.rm(path, { force: true, recursive: true });
    const touched = [...Object.keys(upserts), ...deletes];
    const manifest = root ? (root.dir ? root.dir + '/' : '') + 'package.json' : 'package.json';
    if (touched.includes(manifest)) {
      installed = false;
      outputTerm?.writeln('\r\n\x1b[33mpackage.json changed. Run Install again to pick up new packages.\x1b[0m');
      renderTopbar();
    }
  } catch (error) {
    outputTerm?.writeln('\r\n\x1b[31mCould not apply an edit: ' + message(error) + '\x1b[0m');
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// ---------- WebContainer ----------

async function startWorkspace() {
  renderWorkspace();
  setState('booting');
  busy = true;
  renderTopbar();
  try {
    container ??= await WebContainer.boot({ coep: 'credentialless', workdirName: 'project' });
    container.on('server-ready', (port, url) => {
      previewUrl = url;
      outputTerm?.writeln('\r\n\x1b[32mDev server ready on port ' + port + '.\x1b[0m');
      setState('running');
      renderPreview();
    });
    container.on('error', (error) => setState('error', error.message));
    await container.mount(toTree(files));
    void startShell();
    busy = false;
    await install();
    if (installed && root?.devScript) await start();
    else if (installed) setState('stopped', 'No dev script in package.json. Use the terminal to run commands.');
  } catch (error) {
    busy = false;
    setState('error', message(error));
    renderError(message(error));
  }
}

async function startShell() {
  if (!container || !shellTerm) return;
  const term = shellTerm;
  const shell = await container.spawn('jsh', { terminal: { cols: term.cols, rows: term.rows }, cwd: root?.dir || undefined });
  void shell.output.pipeTo(new WritableStream({ write: (chunk) => term.write(chunk) }));
  const input = shell.input.getWriter();
  term.onData((data) => void input.write(data));
  term.onResize(({ cols, rows }) => shell.resize({ cols, rows }));
}

async function run(command: string[], label: UiState): Promise<number> {
  if (!container || !root) return 1;
  const term = outputTerm;
  term?.writeln('\r\n\x1b[2m$ ' + command.join(' ') + (root.dir ? '  (in ' + root.dir + ')' : '') + '\x1b[0m');
  setState(label);
  const process = await container.spawn(command[0], command.slice(1), {
    cwd: root.dir || undefined,
    terminal: term ? { cols: term.cols, rows: term.rows } : undefined,
  });
  void process.output.pipeTo(new WritableStream({ write: (chunk) => term?.write(chunk) }));
  if (label === 'starting') {
    devProcess = process;
    void process.exit.then((code) => {
      if (devProcess !== process) return;
      devProcess = null;
      previewUrl = null;
      renderPreview();
      if (code === 0 || state === 'stopped') setState('stopped');
      else setState('error', 'The dev server exited with code ' + code + '. Check the output.');
    });
    return 0;
  }
  return process.exit;
}

async function install() {
  if (!root || busy) return;
  busy = true;
  const code = await run(commandsFor(root.packageManager, root.devScript).install, 'installing');
  busy = false;
  installed = code === 0;
  if (!installed) setState('error', 'Install failed with code ' + code + '. Check the output, fix package.json, then try Install again.');
  else setState('stopped');
}

async function start() {
  if (!root || busy || devProcess) return;
  const { dev } = commandsFor(root.packageManager, root.devScript);
  if (!dev) return;
  busy = true;
  await run(dev, 'starting');
  busy = false;
  renderTopbar();
}

function stop() {
  if (!devProcess) return;
  const process = devProcess;
  devProcess = null;
  state = 'stopped';
  process.kill();
  previewUrl = null;
  renderPreview();
  outputTerm?.writeln('\r\n\x1b[2mStopped.\x1b[0m');
  setState('stopped');
}

async function restart() {
  stop();
  await start();
}

/** Text files changed inside the container since load, sent back to yp. */
async function syncBack() {
  if (!container) return;
  const current: RunnerFileMap = {};
  const walk = async (dir: string) => {
    const entries = await container!.fs.readdir(dir || '.', { withFileTypes: true });
    for (const entry of entries) {
      const path = dir ? dir + '/' + entry.name : entry.name;
      if (SYNC_SKIP.test(path)) continue;
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) {
        const bytes = await container!.fs.readFile(path);
        if (bytes.byteLength > SYNC_MAX_BYTES) continue;
        try {
          current[path] = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        } catch {
          // Binary file: skip.
        }
      }
    }
  };
  try {
    await walk('');
    const skipped = Object.fromEntries(Object.entries(files).filter(([path]) => SYNC_SKIP.test(path)));
    const delta = fileDelta(files, { ...current, ...skipped });
    const count = Object.keys(delta.upserts).length + delta.deletes.length;
    if (count === 0) {
      outputTerm?.writeln('\r\n\x1b[2mNothing to send back. yp. already has every file.\x1b[0m');
      return;
    }
    post({ type: 'yp:runner:sync-back', version: RUNNER_PROTOCOL_VERSION, session, ...delta });
    files = { ...current, ...skipped };
    outputTerm?.writeln('\r\n\x1b[32mSent ' + count + ' file changes back to yp.\x1b[0m');
  } catch (error) {
    outputTerm?.writeln('\r\n\x1b[31mSync failed: ' + message(error) + '\x1b[0m');
  }
}

// ---------- rendering ----------

let topbar: HTMLElement | null = null;
let previewPane: HTMLElement | null = null;

function renderTopbar() {
  if (!topbar) return;
  const noScript = !root?.devScript;
  const startReason = !installed ? 'Install packages first.' : noScript ? 'package.json has no dev, start or preview script.' : devProcess ? 'Already running.' : busy ? 'Wait for the current step.' : '';
  const reasonText = busy ? '' : state === 'error' ? lastError ?? '' : startReason && !devProcess ? startReason : '';
  topbar.replaceChildren(
    h('span', { className: 'brand' }, 'yp. runner'),
    h('span', { className: 'project', title: projectName }, projectName + (root?.dir ? ' / ' + root.dir : '')),
    h('span', { className: 'status', 'data-state': state, role: 'status' }, STATE_LABEL[state]),
    h('span', { className: 'reason' }, reasonText),
    h('span', { className: 'spacer' }),
    h('button', { className: 'btn', onClick: () => void install(), disabled: busy || Boolean(devProcess), title: devProcess ? 'Stop the dev server first.' : 'Install packages' }, 'Install'),
    devProcess
      ? h('button', { className: 'btn', onClick: stop }, 'Stop')
      : h('button', { className: 'btn btn-primary', onClick: () => void start(), disabled: Boolean(startReason), title: startReason || 'Start the dev server' }, 'Start'),
    h('button', { className: 'btn', onClick: () => void restart(), disabled: !devProcess || busy, title: devProcess ? 'Restart the dev server' : 'Start the dev server first.' }, 'Restart'),
    parentOrigin ? h('button', { className: 'btn', onClick: () => void syncBack(), disabled: !container, title: container ? 'Send files changed in the terminal back to yp.' : 'Node is still starting.' }, 'Send changes to yp.') : '',
  );
}

function renderPreview() {
  if (!previewPane) return;
  if (previewUrl) {
    const url = previewUrl;
    previewPane.replaceChildren(
      h('div', { className: 'urlbar' }, h('span', { className: 'mono', title: url }, url), h('button', { className: 'btn', onClick: () => window.open(url, '_blank', 'noopener') }, 'Open in new tab')),
      h('iframe', { src: url, title: 'Preview of ' + projectName, allow: 'cross-origin-isolated; clipboard-read; clipboard-write' }),
    );
  } else {
    const text = state === 'error' ? 'No preview. ' + (lastError ?? 'Check the output.') : state === 'stopped' ? 'The dev server is stopped. Press Start to see the preview.' : 'The preview appears here when the dev server is ready.';
    previewPane.replaceChildren(h('div', { className: 'empty' }, state === 'booting' || state === 'installing' || state === 'starting' ? h('span', { className: 'spinner', 'aria-hidden': 'true' }) : null, text));
  }
}

function makeTerminal(host: HTMLElement): Terminal {
  const term = new Terminal({ convertEol: true, fontSize: 13, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', theme: { background: '#000000' }, scrollback: 5000 });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.open(host);
  fits.push(fit);
  requestAnimationFrame(() => fit.fit());
  return term;
}

function renderWorkspace() {
  topbar = h('header', { className: 'topbar' });
  previewPane = h('section', { className: 'preview', 'aria-label': 'Preview' });
  const outputHost = h('div', { className: 'term', id: 'output-term', role: 'region', 'aria-label': 'Install and dev server output' });
  const shellHost = h('div', { className: 'term', id: 'shell-term', hidden: true, role: 'region', 'aria-label': 'Terminal' });
  const outputTab = h('button', { className: 'tab', role: 'tab', 'aria-selected': 'true' }, 'Output');
  const shellTab = h('button', { className: 'tab', role: 'tab', 'aria-selected': 'false' }, 'Terminal');
  const select = (shell: boolean) => {
    outputTab.setAttribute('aria-selected', String(!shell));
    shellTab.setAttribute('aria-selected', String(shell));
    outputHost.hidden = shell;
    shellHost.hidden = !shell;
    requestAnimationFrame(() => fits.forEach((fit) => fit.fit()));
    (shell ? shellTerm : outputTerm)?.focus();
  };
  outputTab.addEventListener('click', () => select(false));
  shellTab.addEventListener('click', () => select(true));
  const banners: HTMLElement[] = [];
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) && (memory === undefined || memory <= 4)) {
    banners.push(h('div', { className: 'banner', role: 'note' }, h('strong', {}, 'Heads up: '), 'phones often run out of memory while installing packages. If the tab reloads, try a desktop browser.'));
  }
  app.replaceChildren(
    topbar,
    ...banners,
    h('main', { className: 'layout' },
      h('section', { className: 'pane' }, h('div', { className: 'tabs', role: 'tablist' }, outputTab, shellTab), outputHost, shellHost),
      previewPane,
    ),
  );
  outputTerm = makeTerminal(outputHost);
  shellTerm = makeTerminal(shellHost);
  window.addEventListener('resize', () => fits.forEach((fit) => fit.fit()));
  renderTopbar();
  renderPreview();
}

function screen(title: string, body: (Node | string)[], actions: Node[] = []) {
  app.replaceChildren(h('main', { className: 'screen' }, h('div', { className: 'card' }, h('h1', {}, title), ...body, actions.length ? h('div', { className: 'actions' }, ...actions) : '')));
}

function renderLoading() {
  screen('Waiting for yp.', [h('p', {}, h('span', { className: 'spinner', 'aria-hidden': 'true' }), 'Connecting to the yp. tab that opened this runner…'), h('p', { className: 'reason' }, 'If nothing happens, go back to yp. and press Run in Node again.')]);
  window.setTimeout(() => {
    if (!parentOrigin && Object.keys(files).length === 0) screen('yp. did not connect', [h('p', {}, 'This runner did not get a project from the tab that opened it. That tab might be on a site this runner does not trust, or it was closed.'), h('p', { className: 'reason' }, 'Trusted sites: ' + allowedOrigins.join(', '))], [demoButton()]);
  }, 8000);
}

function renderEmpty() {
  screen('Nothing to run', [h('p', {}, 'This project has no package.json, so there is no Node app to start. Add a package.json in yp. (or start from a Node starter), then press Run in Node again.')], [demoButton()]);
}

function renderError(detail: string) {
  screen('The runner hit a problem', [h('p', {}, detail), h('p', { className: 'reason' }, 'Reload this tab to try again. If it keeps failing, use desktop Chrome, Edge or Firefox.')], [h('button', { className: 'btn btn-primary', onClick: () => location.reload() }, 'Reload runner')]);
}

function renderRootPicker(roots: NodeRoot[]) {
  let choice = roots[0].dir;
  const list = h('div', { className: 'roots', role: 'radiogroup', 'aria-label': 'Folder to run' },
    ...roots.map((item, index) => {
      const input = h('input', { type: 'radio', name: 'root', value: item.dir, checked: index === 0 });
      input.addEventListener('change', () => { choice = item.dir; });
      return h('label', { className: 'root' }, input, h('span', {}, h('span', { className: 'mono' }, item.dir || '(project root)'), h('small', {}, item.name + ' · ' + item.packageManager + ' · ' + (item.devScript ? 'runs "' + item.devScript + '"' : 'no dev script'))));
    }),
  );
  screen('Pick the folder to run', [h('p', {}, 'This project has more than one Node app. Choose the one with the dev server you want. All files are still mounted, so workspaces resolve.'), list], [
    h('button', { className: 'btn btn-primary', onClick: () => { root = roots.find((item) => item.dir === choice) ?? roots[0]; void startWorkspace(); } }, 'Run this folder'),
  ]);
}

function demoButton(): HTMLButtonElement {
  return h('button', { className: 'btn btn-primary', onClick: () => loadProject('Demo server', DEMO) }, 'Try a demo project');
}

const DEMO: RunnerFileMap = {
  'package.json': JSON.stringify({ name: 'yp-runner-demo', private: true, type: 'module', scripts: { dev: 'node server.js' } }, null, 2) + '\n',
  'server.js': [
    "import { createServer } from 'node:http';",
    '',
    'const html = ' + "'<!doctype html><title>yp. runner</title><body style=\"font-family:system-ui;padding:40px\"><h1>Hello from Node</h1><p>This page is served by a Node server running in your browser.</p></body>';",
    '',
    "createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(html); }).listen(3000, () => console.log('Listening on http://localhost:3000'));",
    '',
  ].join('\n'),
};

function renderStandalone() {
  screen('yp. runner', [
    h('p', {}, 'Runs yp. projects with Node in your browser, using WebContainers. Open a project in yp. and press Run in Node to send it here.'),
    h('p', { className: 'reason' }, 'Trusted yp. sites: ' + allowedOrigins.join(', ')),
  ], [demoButton(), h('a', { className: 'btn', href: allowedOrigins[0], style: 'display:inline-flex;align-items:center;text-decoration:none' }, 'Open yp.')]);
}

function renderUnsupported() {
  screen('This browser cannot run Node here', [
    h('p', {}, 'The runner needs cross-origin isolation (SharedArrayBuffer), and this page is not isolated. This usually means the browser does not support WebContainers or the site headers are missing.'),
    h('p', { className: 'reason' }, 'Use a recent desktop Chrome, Edge, Firefox or Safari 16.4+. Private windows and some in-app browsers block it.'),
  ], [h('button', { className: 'btn btn-primary', onClick: () => location.reload() }, 'Reload runner')]);
}

// ---------- boot ----------

window.addEventListener('beforeunload', () => {
  if (parentOrigin) post({ type: 'yp:runner:status', version: RUNNER_PROTOCOL_VERSION, session, state: 'stopped', detail: 'Runner tab closed.' });
});

async function bootSession() {
  const handoff = await readHandoff(session);
  if (handoff && isAllowedOrigin(handoff.parentOrigin, allowedOrigins)) {
    parentOrigin = handoff.parentOrigin;
    connectRelay();
    loadProject(handoff.name, handoff.files, handoff.root);
    return;
  }
  if (window.opener) {
    connectRelay();
    renderLoading();
    announceReady();
    return;
  }
  renderStandalone();
}

if (!window.crossOriginIsolated) {
  renderUnsupported();
} else if (/^[A-Za-z0-9_-]{8,128}$/.test(session)) {
  void bootSession();
} else {
  renderStandalone();
}
