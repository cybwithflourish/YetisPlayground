// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  DEFAULT_ALLOWED_ORIGINS,
  DEV_RUNNER_URL,
  RUNNER_PROTOCOL_VERSION,
  commandsFor,
  detectPackageManager,
  fileDelta,
  isAllowedOrigin,
  isRunnerMessage,
  needsNode,
  newSessionId,
  nodeRoots,
  normalizeOrigin,
  openRunner,
  parseAllowedOrigins,
  runnerUrl,
  safePath,
  type RunnerMessage,
} from './runner-bridge';

const pkg = (name: string, scripts: Record<string, string> = {}, extra: Record<string, unknown> = {}) => JSON.stringify({ name, scripts, ...extra });
const S = 'abcdef0123456789';

describe('runner protocol copy', () => {
  it('runner/src/protocol.ts matches src/lib/runner-protocol.ts', () => {
    assert.equal(readFileSync('runner/src/protocol.ts', 'utf8'), readFileSync('src/lib/runner-protocol.ts', 'utf8'));
  });
});

describe('Node folder detection', () => {
  it('finds the frontend in a suioutkit-like monorepo', () => {
    const files = {
      'README.md': '# suioutkit',
      'move/Move.toml': '[package]',
      'move/sources/kit.move': 'module kit::kit;',
      'package.json': pkg('suioutkit', { lint: 'eslint .' }, { workspaces: ['frontend', 'scripts'], packageManager: 'pnpm@9.1.0' }),
      'pnpm-lock.yaml': 'lockfileVersion: 9',
      'frontend/package.json': pkg('suioutkit-frontend', { dev: 'next dev', build: 'next build' }),
      'scripts/package.json': pkg('deploy-scripts', { deploy: 'tsx deploy.ts' }),
      'frontend/node_modules/react/package.json': pkg('react', { dev: 'x' }),
      'frontend/.next/package.json': pkg('built'),
    };
    const roots = nodeRoots(files);
    assert.deepEqual(roots.map((root) => root.dir), ['frontend', '', 'scripts']);
    assert.equal(roots[0].devScript, 'dev');
    assert.equal(roots[0].packageManager, 'pnpm');
    assert.equal(roots[1].devScript, null);
    assert.equal(roots[0].name, 'suioutkit-frontend');
  });

  it('prefers a root app with a dev script and falls back to start or preview', () => {
    const roots = nodeRoots({
      'package.json': pkg('app', { dev: 'vite' }),
      'web/package.json': pkg('web', { dev: 'vite' }),
      'tools/x/package.json': pkg('', { start: 'node x.js' }),
    });
    assert.deepEqual(roots.map((root) => root.dir), ['', 'web', 'tools/x']);
    assert.equal(roots[2].devScript, 'start');
    assert.equal(roots[2].name, 'tools/x');
    assert.equal(nodeRoots({ 'package.json': '{not json' })[0].devScript, null);
    assert.deepEqual(nodeRoots({ 'Move.toml': '' }), []);
  });

  it('detects the package manager', () => {
    assert.equal(detectPackageManager({ 'package.json': pkg('a', {}, { packageManager: 'yarn@4.0.0' }) }, ''), 'yarn');
    assert.equal(detectPackageManager({ 'package.json': pkg('a'), 'web/package.json': pkg('w'), 'web/pnpm-lock.yaml': '' }, 'web'), 'pnpm');
    assert.equal(detectPackageManager({ 'package.json': pkg('a'), 'yarn.lock': '', 'web/package.json': pkg('w') }, 'web'), 'yarn');
    assert.equal(detectPackageManager({ 'package.json': pkg('a'), 'package-lock.json': '{}' }, ''), 'npm');
    assert.equal(detectPackageManager({ 'package.json': pkg('a') }, ''), 'npm');
  });

  it('builds install and dev commands', () => {
    assert.deepEqual(commandsFor('npm', 'dev'), { install: ['npm', 'install'], dev: ['npm', 'run', 'dev'] });
    assert.deepEqual(commandsFor('pnpm', 'start'), { install: ['pnpm', 'install'], dev: ['pnpm', 'start'] });
    assert.deepEqual(commandsFor('yarn', null), { install: ['yarn', 'install'], dev: null });
  });
});

describe('origins', () => {
  it('parses allowed origins with defaults', () => {
    assert.deepEqual(parseAllowedOrigins(undefined), DEFAULT_ALLOWED_ORIGINS);
    assert.deepEqual(parseAllowedOrigins('  '), DEFAULT_ALLOWED_ORIGINS);
    assert.deepEqual(parseAllowedOrigins('https://a.dev/path, http://localhost:3000 https://a.dev ftp://x javascript:alert(1)'), ['https://a.dev', 'http://localhost:3000']);
  });

  it('validates origins exactly', () => {
    const allowed = parseAllowedOrigins('https://yp.cybwithflourish.tech');
    assert.ok(isAllowedOrigin('https://yp.cybwithflourish.tech', allowed));
    assert.ok(!isAllowedOrigin('https://yp.cybwithflourish.tech.evil.com', allowed));
    assert.ok(!isAllowedOrigin('http://yp.cybwithflourish.tech', allowed));
    assert.ok(!isAllowedOrigin('https://evil.yp.cybwithflourish.tech', allowed));
    assert.ok(!isAllowedOrigin('null', allowed));
    assert.equal(normalizeOrigin('https://run.example.com:8443/x?y'), 'https://run.example.com:8443');
    assert.equal(normalizeOrigin('data:text/html,hi'), null);
  });
});

describe('messages', () => {
  const base = { version: RUNNER_PROTOCOL_VERSION, session: S };

  it('accepts well-formed messages', () => {
    const good: RunnerMessage[] = [
      { type: 'yp:runner:ready', ...base },
      { type: 'yp:runner:load', ...base, name: 'App', files: { 'package.json': '{}', 'src/a.ts': '' }, root: 'web' },
      { type: 'yp:runner:file-update', ...base, upserts: { 'a.ts': 'x' }, deletes: ['b.ts'] },
      { type: 'yp:runner:sync-back', ...base, upserts: {}, deletes: [] },
      { type: 'yp:runner:status', ...base, state: 'running', detail: 'ok' },
    ];
    for (const message of good) assert.ok(isRunnerMessage(message), message.type);
  });

  it('rejects bad messages', () => {
    const bad: unknown[] = [
      null,
      'yp:runner:ready',
      { type: 'yp:runner:ready', version: 2, session: S },
      { type: 'yp:runner:ready', version: 1, session: 'short' },
      { type: 'yp:runner:ready', version: 1, session: 'has spaces in it!' },
      { type: 'yp:runner:unknown', ...base },
      { type: 'yp:runner:load', ...base, name: 'x', files: { '../etc/passwd': 'x' } },
      { type: 'yp:runner:load', ...base, name: 'x', files: { '/abs': 'x' } },
      { type: 'yp:runner:load', ...base, name: 'x', files: { 'a.ts': 5 } },
      { type: 'yp:runner:load', ...base, name: 'x', files: [] },
      { type: 'yp:runner:load', ...base, name: 'x', files: {}, root: '../up' },
      { type: 'yp:runner:file-update', ...base, upserts: {}, deletes: ['a/../../b'] },
      { type: 'yp:runner:file-update', ...base, upserts: {}, deletes: 'a' },
      { type: 'yp:runner:status', ...base, state: 'hacked' },
    ];
    for (const message of bad) assert.ok(!isRunnerMessage(message), JSON.stringify(message));
  });

  it('checks paths', () => {
    assert.ok(safePath('src/app/page.tsx'));
    for (const path of ['', '/x', 'a//b', './a', 'a/..', 'a\\b', 'a\0b']) assert.ok(!safePath(path), path);
  });

  it('computes file deltas and session ids', () => {
    assert.deepEqual(fileDelta({ a: '1', b: '2', c: '3' }, { a: '1', b: '22', d: '4' }), { upserts: { b: '22', d: '4' }, deletes: ['c'] });
    const id = newSessionId();
    assert.match(id, /^[0-9a-f]{32}$/);
    assert.notEqual(id, newSessionId());
  });
});

describe('runnerUrl and needsNode', () => {
  it('reads NEXT_PUBLIC_RUNNER_URL and defaults to localhost in dev', () => {
    assert.equal(runnerUrl({ NEXT_PUBLIC_RUNNER_URL: 'https://run.yp.cybwithflourish.tech/', NODE_ENV: 'production' }), 'https://run.yp.cybwithflourish.tech');
    assert.equal(
      runnerUrl({ NEXT_PUBLIC_RUNNER_URL: 'https://run.yp.cybwithflourish.tech,https://yp-runner.vercel.app', NODE_ENV: 'production' }),
      'https://run.yp.cybwithflourish.tech',
    );
    assert.equal(
      runnerUrl({ NEXT_PUBLIC_RUNNER_URL: 'bad, https://run.yp.cybwithflourish.tech/ ', NODE_ENV: 'production' }),
      'https://run.yp.cybwithflourish.tech',
    );
    assert.equal(runnerUrl({ NODE_ENV: 'development' }), DEV_RUNNER_URL);
    assert.equal(runnerUrl({ NODE_ENV: 'production' }), null);
    assert.equal(runnerUrl({ NEXT_PUBLIC_RUNNER_URL: 'not a url', NODE_ENV: 'production' }), null);
  });

  it('needs Node for package.json projects and blank workspaces only', () => {
    assert.ok(needsNode({ files: { 'web/package.json': '{}' } }));
    assert.ok(needsNode({ files: {}, workspace: 'general' }));
    assert.ok(!needsNode({ files: { 'Move.toml': '', 'sources/a.move': '' } }));
  });
});

describe('openRunner', () => {
  const RUNNER = 'https://run.example.com';

  function fakeHost() {
    const sent: { message: RunnerMessage; origin: string }[] = [];
    const target = { closed: false, postMessage: (message: RunnerMessage, origin: string) => sent.push({ message, origin }) };
    let listener: ((event: MessageEvent) => void) | null = null;
    let tick: (() => void) | null = null;
    let opened = '';
    const host = {
      open: (url?: string | URL) => { opened = String(url); return target as unknown as Window; },
      addEventListener: (_type: string, fn: EventListener) => { listener = fn as (event: MessageEvent) => void; },
      removeEventListener: () => { listener = null; },
      setInterval: (fn: () => void) => { tick = fn; return 1; },
      clearInterval: () => { tick = null; },
    };
    const deliver = (data: unknown, origin = RUNNER, source: unknown = target) => listener?.({ data, origin, source } as MessageEvent);
    return { host: host as never, target, sent, deliver, opened: () => opened, tick: () => tick?.(), listening: () => listener !== null };
  }

  it('hands off files after ready and pushes live edits', () => {
    const fake = fakeHost();
    const states: string[] = [];
    const synced: unknown[] = [];
    const session = openRunner({ url: RUNNER, name: 'App', files: { 'package.json': '{}' }, win: fake.host, onState: (state) => states.push(state), onSyncBack: (delta) => synced.push(delta) })!;
    assert.ok(session);
    assert.equal(fake.opened(), RUNNER + '/bridge.html#session=' + session.session);
    assert.deepEqual(states, ['waiting']);

    // Edits before ready only update the snapshot.
    assert.ok(session.update({ 'package.json': '{}', 'a.ts': '1' }));
    assert.equal(fake.sent.length, 0);

    const ready = { type: 'yp:runner:ready', version: 1, session: session.session };
    fake.deliver(ready, 'https://evil.example.com');
    fake.deliver(ready, RUNNER, {});
    fake.deliver({ ...ready, session: 'ffffffffffffffff' });
    assert.equal(fake.sent.length, 0, 'wrong origin, source or session is ignored');

    fake.deliver(ready);
    assert.equal(fake.sent.length, 1);
    assert.equal(fake.sent[0].origin, RUNNER);
    assert.deepEqual(fake.sent[0].message, { type: 'yp:runner:load', version: 1, session: session.session, name: 'App', files: { 'package.json': '{}', 'a.ts': '1' } });

    session.update({ 'package.json': '{}', 'a.ts': '1' });
    assert.equal(fake.sent.length, 1, 'no-op edits send nothing');
    session.update({ 'package.json': '{}', 'b.ts': '2' });
    assert.deepEqual(fake.sent[1].message, { type: 'yp:runner:file-update', version: 1, session: session.session, upserts: { 'b.ts': '2' }, deletes: ['a.ts'] });

    fake.deliver({ type: 'yp:runner:status', version: 1, session: session.session, state: 'running' });
    fake.deliver({ type: 'yp:runner:sync-back', version: 1, session: session.session, upserts: { 'c.ts': '3' }, deletes: [] });
    assert.deepEqual(states, ['waiting', 'running']);
    assert.deepEqual(synced, [{ upserts: { 'c.ts': '3' }, deletes: [] }]);
    session.update({ 'package.json': '{}', 'b.ts': '2', 'c.ts': '3' });
    assert.equal(fake.sent.length, 2, 'synced-back files are not echoed');

    fake.target.closed = true;
    fake.tick();
    assert.deepEqual(states.at(-1), 'closed');
    assert.ok(!fake.listening());
    assert.equal(session.update({}), false);
    assert.equal(session.isOpen(), false);
  });

  it('keeps syncing through the relay iframe after COOP severs window.opener', () => {
    const targetSent: { message: RunnerMessage; origin: string }[] = [];
    const relaySent: { message: RunnerMessage; origin: string }[] = [];
    const target = { closed: false, postMessage: (message: RunnerMessage, origin: string) => targetSent.push({ message, origin }) };
    const relayWindow = { postMessage: (message: RunnerMessage, origin: string) => relaySent.push({ message, origin }) };
    let removed = false;
    const frame = {
      src: '',
      style: { display: '' },
      contentWindow: relayWindow,
      setAttribute: () => {},
      remove: () => { removed = true; },
    };
    let listener: ((event: MessageEvent) => void) | null = null;
    let tick: (() => void) | null = null;
    const host = {
      open: () => target as unknown as Window,
      addEventListener: (_type: string, fn: EventListener) => { listener = fn as (event: MessageEvent) => void; },
      removeEventListener: () => { listener = null; },
      setInterval: (fn: () => void) => { tick = fn; return 1; },
      clearInterval: () => { tick = null; },
      document: {
        createElement: () => frame,
        body: { appendChild: () => frame },
      },
    };
    const deliver = (data: unknown, source: unknown) => listener?.({ data, origin: RUNNER, source } as MessageEvent);
    const runTick = () => tick?.();
    const states: string[] = [];
    const session = openRunner({
      url: RUNNER + ',https://fallback.example.com',
      name: 'App',
      files: { 'package.json': '{}' },
      win: host as never,
      onState: (state) => states.push(state),
    })!;
    assert.ok(session);
    assert.equal(frame.src, RUNNER + '/bridge.html?relay=1#session=' + session.session);

    // Bridge page announces ready via opener and receives load.
    deliver({ type: 'yp:runner:ready', version: 1, session: session.session }, target);
    assert.equal(targetSent.length, 1);
    assert.equal(targetSent[0].message.type, 'yp:runner:load');

    // Bridge navigates to COOP-isolated /, so target.closed becomes true in yp.
    target.closed = true;
    runTick();
    assert.equal(session.isOpen(), true, 'session stays open via relay iframe after COOP swap');

    // Subsequent edits flow through the relay iframe.
    assert.equal(session.update({ 'package.json': '{}', 'index.ts': 'console.log(1)' }), true);
    assert.equal(relaySent.length, 1);
    assert.deepEqual(relaySent[0].message, {
      type: 'yp:runner:file-update',
      version: 1,
      session: session.session,
      upserts: { 'index.ts': 'console.log(1)' },
      deletes: [],
    });

    // Status and close arrive through the relay iframe.
    deliver({ type: 'yp:runner:status', version: 1, session: session.session, state: 'running' }, relayWindow);
    assert.deepEqual(states, ['waiting', 'running']);

    deliver({ type: 'yp:runner:status', version: 1, session: session.session, state: 'stopped', detail: 'Runner tab closed.' }, relayWindow);
    assert.equal(session.isOpen(), false);
    assert.equal(removed, true);
    assert.deepEqual(states.at(-1), 'closed');
  });

  it('returns null for a bad URL or a blocked pop-up', () => {
    const fake = fakeHost();
    assert.equal(openRunner({ url: 'not a url', name: 'x', files: {}, win: fake.host }), null);
    const blocked = { ...fakeHost().host as object, open: () => null } as never;
    assert.equal(openRunner({ url: RUNNER, name: 'x', files: {}, win: blocked }), null);
  });
});
