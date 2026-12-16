// SPDX-License-Identifier: GPL-3.0-only

/**
 * Browser side of full-stack projects. Loaded with import() only when a project has a frontend,
 * API routes or TS tests, so the editor's first load does not carry sucrase or this code.
 */

import { transform } from 'sucrase';
import {
  RUNTIME_SPECIFIERS,
  buildModuleGraph,
  envModuleSource,
  frontendEntry,
  matchApiRoute,
  apiRouteFiles,
  tsTestFiles,
  type FullStackEnv,
  type TsTestResult,
} from './fullstack';
import type { FileMap } from './types';

export type SignBridge = (txJson: string, source: 'preview' | 'tests') => Promise<{ digest: string }>;

function runtimeBase(): string {
  return window.location.origin + '/yp-runtime/';
}

function utf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

export function moduleUrl(code: string, path = 'module.js'): string {
  return 'data:text/javascript;base64,' + utf8Base64(code + '\n//# sourceURL=yp:///' + path);
}

export function transpileSource(path: string, source: string): string {
  const jsx = /\.(tsx|jsx)$/.test(path);
  const ts = /\.tsx?$/.test(path);
  const transforms: ('typescript' | 'jsx')[] = [];
  if (ts) transforms.push('typescript');
  if (jsx) transforms.push('jsx');
  if (transforms.length === 0) return source;
  return transform(source, { transforms, jsxRuntime: 'automatic', production: true, filePath: path, disableESTransforms: true }).code;
}

function compile(files: FileMap, entries: string[], env: FullStackEnv) {
  const envUrl = moduleUrl(envModuleSource(env), '@yp/env.js');
  const base = runtimeBase();
  return buildModuleGraph(files, entries, {
    bare: (specifier) => (specifier === '@yp/env' ? envUrl : RUNTIME_SPECIFIERS[specifier] ? base + RUNTIME_SPECIFIERS[specifier] : undefined),
    transpile: transpileSource,
    toUrl: moduleUrl,
  });
}

// ---------------------------------------------------------------------------------------------
// Preview document

export interface PreviewConfig {
  env: FullStackEnv;
  signer: string | null;
}

const BRIDGE = String.raw`(function(){
  var cfg = window.__YP_PREVIEW__;
  var post = function(msg){ try { window.parent.postMessage(msg, cfg.parentOrigin); } catch (e) {} };
  var show = function(v){ if (v instanceof Error) return v.message; if (typeof v === 'string') return v; try { return JSON.stringify(v); } catch (e) { return String(v); } };
  ['log','info','warn','error'].forEach(function(level){
    var orig = console[level];
    console[level] = function(){ var args = [].slice.call(arguments); post({ type: 'yp-log', level: level, text: args.map(show).join(' ') }); return orig.apply(console, args); };
  });
  window.addEventListener('error', function(e){ post({ type: 'yp-log', level: 'error', text: (e.error && e.error.message) || e.message }); });
  window.addEventListener('unhandledrejection', function(e){ post({ type: 'yp-log', level: 'error', text: 'Unhandled rejection: ' + show(e.reason) }); });
  var seq = 0, waits = {};
  window.addEventListener('message', function(e){
    if (e.source !== window.parent) return;
    var d = e.data || {};
    if (d.type === 'yp-fetch-result' && waits[d.id]) {
      var w = waits[d.id]; delete waits[d.id];
      if (d.error) w.reject(new TypeError(d.error));
      else w.resolve(new Response(d.status === 204 || d.status === 304 ? null : d.body, { status: d.status, headers: d.headers }));
    }
  });
  var realFetch = window.fetch.bind(window);
  window.fetch = function(input, init){
    var url;
    try { url = new URL(typeof input === 'string' ? input : (input && input.url) || String(input), cfg.parentOrigin + '/'); } catch (e) { return realFetch(input, init); }
    var local = url.origin === cfg.parentOrigin && (url.pathname === '/api' || url.pathname.indexOf('/api/') === 0);
    if (!local) return realFetch(input, init);
    var req = new Request(url.toString(), input instanceof Request ? input : init);
    return req.text().then(function(body){
      var headers = []; req.headers.forEach(function(v, k){ headers.push([k, v]); });
      return new Promise(function(resolve, reject){
        var id = ++seq; waits[id] = { resolve: resolve, reject: reject };
        post({ type: 'yp-fetch', id: id, request: { method: req.method, path: url.pathname + url.search, headers: headers, body: req.method === 'GET' || req.method === 'HEAD' ? null : body } });
      });
    });
  };
})();`;

function escapeScript(json: string): string {
  return json.replace(/</g, '\\u003c');
}

/** A complete srcdoc for the sandboxed preview iframe, or an error message to show instead. */
export function previewDocument(files: FileMap, config: PreviewConfig): { html: string } | { error: string } {
  const entry = frontendEntry(files);
  if (!entry) return { error: 'Add frontend/main.tsx to preview a frontend.' };
  let graph;
  try {
    graph = compile(files, [entry], config.env);
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  const origin = window.location.origin;
  const settings = { network: config.env.network, address: config.env.address, rpcUrl: config.env.rpcUrl, parentOrigin: origin, signer: config.signer };
  const head = '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<script>window.__YP_PREVIEW__=' + escapeScript(JSON.stringify(settings)) + ';' + BRIDGE + '</' + 'script>';
  const boot = '<script type="module">import(' + JSON.stringify(graph.urls[entry]) + ').catch(function(e){console.error(e&&e.message||String(e));});</' + 'script>';
  const page = files['frontend/index.html'];
  let html: string;
  if (page) {
    const cleaned = page.replace(/<script\b[^>]*\bsrc=["'][^"']*main\.[jt]sx?["'][^>]*>\s*<\/script>/gi, '');
    html = /<head[^>]*>/i.test(cleaned) ? cleaned.replace(/<head[^>]*>/i, (tag) => tag + head) : head + cleaned;
    html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, boot + '</body>') : html + boot;
  } else {
    html = '<!doctype html><html><head>' + head + '</head><body><div id="root"></div>' + boot + '</body></html>';
  }
  return { html };
}

// ---------------------------------------------------------------------------------------------
// API routes

export interface ApiRequest { method: string; path: string; headers: [string, string][]; body: string | null }
export interface ApiResponse { status: number; headers: [string, string][]; body: string }

export class ApiHost {
  private worker: Worker | null = null;
  private seq = 0;
  private waits = new Map<number, (response: ApiResponse) => void>();
  private cache = new Map<string, string>();

  constructor(private files: FileMap, private env: FullStackEnv) {}

  routes(): string[] {
    return apiRouteFiles(this.files);
  }

  async handle(request: ApiRequest): Promise<ApiResponse> {
    const match = matchApiRoute(this.files, request.path);
    if (!match) return { status: 404, headers: [['content-type', 'application/json']], body: JSON.stringify({ error: 'No api/ file handles ' + request.path.split('?')[0] }) };
    let url = this.cache.get(match.file);
    if (!url) {
      try {
        url = compile(this.files, [match.file], this.env).urls[match.file];
      } catch (error) {
        return { status: 500, headers: [['content-type', 'application/json']], body: JSON.stringify({ error: error instanceof Error ? error.message : String(error) }) };
      }
      this.cache.set(match.file, url);
    }
    if (!this.worker) {
      this.worker = new Worker(runtimeBase() + 'worker-api.js', { type: 'module', name: 'yp-api' });
      this.worker.addEventListener('message', (event: MessageEvent<ApiResponse & { id: number }>) => {
        const done = this.waits.get(event.data.id);
        this.waits.delete(event.data.id);
        done?.({ status: event.data.status, headers: event.data.headers, body: event.data.body });
      });
    }
    const id = ++this.seq;
    const worker = this.worker;
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        this.waits.delete(id);
        resolve({ status: 504, headers: [['content-type', 'application/json']], body: JSON.stringify({ error: 'The API route took longer than 30 seconds.' }) });
      }, 30_000);
      this.waits.set(id, (response) => { window.clearTimeout(timer); resolve(response); });
      worker.postMessage({ id, url, params: match.params, request });
    });
  }

  dispose() {
    this.worker?.terminate();
    this.worker = null;
    // Answer requests still in flight so the page can retry instead of waiting for the timeout.
    for (const done of this.waits.values()) done({ status: 503, headers: [['content-type', 'application/json']], body: JSON.stringify({ error: 'The preview reloaded.' }) });
    this.waits.clear();
  }
}

// ---------------------------------------------------------------------------------------------
// TypeScript tests

export async function runTsTests(files: FileMap, env: FullStackEnv, sign: SignBridge, onLog?: (text: string) => void): Promise<{ results: TsTestResult[]; error?: string }> {
  const list = tsTestFiles(files);
  if (list.length === 0) return { results: [] };
  let graph;
  try {
    graph = compile(files, list, env);
  } catch (error) {
    return { results: [], error: error instanceof Error ? error.message : String(error) };
  }
  const worker = new Worker(runtimeBase() + 'worker-tests.js', { type: 'module', name: 'yp-tests' });
  try {
    return await new Promise((resolve) => {
      const timer = window.setTimeout(() => resolve({ results: [], error: 'TS tests took longer than 3 minutes.' }), 180_000);
      worker.addEventListener('error', (event) => {
        window.clearTimeout(timer);
        resolve({ results: [], error: event.message || 'The test worker failed to start.' });
      });
      worker.addEventListener('message', (event: MessageEvent<{ type: string; id?: number; tx?: string; text?: string; results?: TsTestResult[] }>) => {
        const data = event.data;
        if (data.type === 'log' && data.text) onLog?.(data.text);
        if (data.type === 'sign' && data.tx && typeof data.id === 'number') {
          const id = data.id;
          sign(data.tx, 'tests').then(
            (result) => worker.postMessage({ type: 'sign-result', id, ok: true, digest: result.digest }),
            (error: unknown) => worker.postMessage({ type: 'sign-result', id, ok: false, error: error instanceof Error ? error.message : String(error) }),
          );
        }
        if (data.type === 'done') {
          window.clearTimeout(timer);
          resolve({ results: data.results ?? [] });
        }
      });
      worker.postMessage({ type: 'run', files: list.map((file) => ({ file, url: graph.urls[file] })), env });
    });
  } finally {
    worker.terminate();
  }
}
