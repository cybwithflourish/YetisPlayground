// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useEffect, useRef, useState } from 'react';
import type { ApiHost } from '@/lib/fullstack-runtime';
import type { FullStackEnv } from '@/lib/fullstack';
import type { FileMap } from '@/lib/types';

interface SignRequest { id: number; summary: string[]; tx: string }
interface LogLine { level: string; text: string }

/** Lists the Move calls in a serialized transaction so the user knows what they approve. */
export function describeTransaction(json: string): string[] {
  try {
    const data = JSON.parse(json) as { commands?: Record<string, unknown>[] };
    const lines = (data.commands ?? []).map((command) => {
      const call = command.MoveCall as { package?: string; module?: string; function?: string } | undefined;
      if (call?.module) {
        const pkg = call.package ?? '';
        return 'Move call ' + (pkg.length > 14 ? pkg.slice(0, 8) + '...' + pkg.slice(-4) : pkg) + '::' + call.module + '::' + call.function;
      }
      const kind = (command as { $kind?: string }).$kind ?? Object.keys(command)[0] ?? 'Command';
      return kind;
    });
    return lines.length ? lines : ['Transaction with no commands'];
  } catch {
    return ['Transaction'];
  }
}

/** Cheap content hash of the files the preview runs, so edits reload it and Move edits do not. */
function hashScripts(files: FileMap): string {
  let hash = 5381;
  for (const path of Object.keys(files).sort()) {
    if (!/^(frontend|api|generated)\//.test(path)) continue;
    const text = path + '\u0000' + files[path];
    for (let index = 0; index < text.length; index += 1) hash = ((hash * 33) ^ text.charCodeAt(index)) >>> 0;
  }
  return hash.toString(36);
}

export default function PreviewPane({
  files,
  env,
  signerLabel,
  onSign,
  onClose,
  variant,
}: {
  files: FileMap;
  env: FullStackEnv;
  signerLabel: string | null;
  onSign: (txJson: string) => Promise<{ digest: string }>;
  onClose: () => void;
  variant: 'dock' | 'sheet';
}) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const hostRef = useRef<ApiHost | null>(null);
  const [doc, setDoc] = useState<{ html: string; version: number } | { error: string; version: number } | null>(null);
  const docVersion = useRef(0);
  const [reload, setReload] = useState(0);
  const [requests, setRequests] = useState<SignRequest[]>([]);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [logsOpen, setLogsOpen] = useState(false);
  const [signing, setSigning] = useState(false);
  const envKey = JSON.stringify(env);
  const filesRef = useRef(files);
  useEffect(() => { filesRef.current = files; }, [files]);
  const scriptKey = hashScripts(files);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void import('@/lib/fullstack-runtime').then((runtime) => {
        if (cancelled) return;
        const current = filesRef.current;
        const nextEnv = JSON.parse(envKey) as FullStackEnv;
        hostRef.current?.dispose();
        hostRef.current = new runtime.ApiHost(current, nextEnv);
        setLogs([]);
        setRequests([]);
        // A new frame mounts only with its new document and API host, so no request reaches a stale host.
        docVersion.current += 1;
        setDoc({ ...runtime.previewDocument(current, { env: nextEnv, signer: signerLabel }), version: docVersion.current });
      });
    }, reload === 0 ? 0 : 50);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [envKey, signerLabel, reload, scriptKey]);

  useEffect(() => () => hostRef.current?.dispose(), []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const frame = frameRef.current?.contentWindow;
      if (!frame || event.source !== frame || event.origin !== 'null') return;
      const data = event.data as { type?: string; id?: number; tx?: string; level?: string; text?: string; request?: { method: string; path: string; headers: [string, string][]; body: string | null } };
      if (data.type === 'yp-log' && typeof data.text === 'string') {
        const line = { level: data.level ?? 'log', text: data.text.slice(0, 2000) };
        setLogs((list) => [...list.slice(-49), line]);
        if (line.level === 'error') setLogsOpen(true);
      }
      if (data.type === 'yp-fetch' && typeof data.id === 'number' && data.request && hostRef.current) {
        const id = data.id;
        void hostRef.current.handle(data.request).then((response) => {
          frame.postMessage({ type: 'yp-fetch-result', id, status: response.status, headers: response.headers, body: response.body }, '*');
        });
      }
      if (data.type === 'yp-sign' && typeof data.id === 'number' && typeof data.tx === 'string') {
        const request = { id: data.id, tx: data.tx, summary: describeTransaction(data.tx) };
        setRequests((list) => [...list, request]);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const answer = async (request: SignRequest, approve: boolean) => {
    const frame = frameRef.current?.contentWindow;
    setRequests((list) => list.filter((item) => item.id !== request.id));
    if (!frame) return;
    if (!approve) {
      frame.postMessage({ type: 'yp-sign-result', id: request.id, ok: false, error: 'Rejected in the playground.' }, '*');
      return;
    }
    setSigning(true);
    try {
      const result = await onSign(request.tx);
      frame.postMessage({ type: 'yp-sign-result', id: request.id, ok: true, digest: result.digest }, '*');
    } catch (error) {
      frame.postMessage({ type: 'yp-sign-result', id: request.id, ok: false, error: error instanceof Error ? error.message : String(error) }, '*');
    } finally {
      setSigning(false);
    }
  };

  const pending = requests[0];
  const errors = logs.filter((line) => line.level === 'error').length;

  return (
    <div className="flex h-full min-h-0 flex-col" data-preview-variant={variant}>
      <div className="flex h-11 shrink-0 items-center gap-2 border-b px-3" style={{ borderColor: 'var(--color-hairline)' }}>
        <span className="text-[13px] font-semibold" style={{ color: 'var(--color-ink-strong)' }}>Preview</span>
        <span className="truncate text-[12px]" style={{ color: 'var(--color-ink-subtle)' }}>
          {env.packageId ? 'Package ' + env.packageId.slice(0, 6) + '...' + env.packageId.slice(-4) : 'Not deployed'} · {env.network}
        </span>
        <button type="button" onClick={() => setReload((value) => value + 1)} title="Rebuild the frontend and reload the preview" className="ml-auto inline-flex h-8 items-center rounded-full px-3 text-[12.5px]" style={{ background: 'var(--color-surface-2)', color: 'var(--color-ink-strong)' }}>
          Reload
        </button>
        <button type="button" aria-label="Close preview" onClick={onClose} className="inline-flex h-8 w-8 items-center justify-center rounded-full" style={{ background: 'var(--color-surface-2)', color: 'var(--color-ink-strong)' }}>
          <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4 L12 12 M12 4 L4 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
        </button>
      </div>
      {pending && (
        <div role="alertdialog" aria-label="Approve transaction" className="shrink-0 border-b px-3 py-2.5 text-[12.5px]" style={{ borderColor: 'var(--color-hairline)', background: 'color-mix(in srgb, var(--color-accent) 12%, var(--color-surface))' }}>
          <p className="font-semibold" style={{ color: 'var(--color-ink-strong)' }}>The preview wants to sign with {signerLabel ?? 'your signer'} on {env.network}</p>
          <ul className="mt-1 break-all" style={{ fontFamily: 'var(--font-mono)', color: 'var(--color-ink)' }}>
            {pending.summary.map((line, index) => <li key={index}>{line}</li>)}
          </ul>
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" disabled={signing} onClick={() => { void answer(pending, false); }} className="dialog-btn h-9 rounded-full px-3 text-[12.5px] font-medium">Reject</button>
            <button type="button" disabled={signing} onClick={() => { void answer(pending, true); }} className="h-9 rounded-full px-3 text-[12.5px] font-semibold disabled:opacity-60" style={{ background: 'var(--color-accent)', color: 'var(--color-accent-ink)' }}>
              {signing ? 'Signing...' : 'Approve'}
            </button>
          </div>
        </div>
      )}
      <div className="relative min-h-0 flex-1" style={{ background: '#101014' }}>
        {doc && 'html' in doc ? (
          <iframe
            ref={frameRef}
            key={doc.version}
            title="Frontend preview"
            sandbox="allow-scripts allow-forms allow-modals"
            srcDoc={doc.html}
            className="absolute inset-0 h-full w-full border-0"
          />
        ) : (
          <div className="flex h-full items-center justify-center p-6 text-center">
            <p className="max-w-sm whitespace-pre-wrap text-[13px] leading-relaxed" style={{ color: '#d4d4d8' }}>{doc ? doc.error : 'Starting preview...'}</p>
          </div>
        )}
      </div>
      <div className="shrink-0 border-t" style={{ borderColor: 'var(--color-hairline)' }}>
        <button type="button" aria-expanded={logsOpen} onClick={() => setLogsOpen((open) => !open)} className="flex h-8 w-full items-center gap-2 px-3 text-[12px]" style={{ color: 'var(--color-ink-subtle)' }}>
          Console{logs.length ? ' · ' + logs.length : ''}{errors ? <span style={{ color: 'var(--color-danger)' }}>{' · ' + errors + ' error' + (errors === 1 ? '' : 's')}</span> : null}
        </button>
        {logsOpen && (
          <pre data-testid="preview-console" className="max-h-32 overflow-auto px-3 pb-2 text-[11.5px] whitespace-pre-wrap" style={{ fontFamily: 'var(--font-mono)' }}>
            {logs.length ? logs.map((line, index) => (
              <div key={index} style={{ color: line.level === 'error' ? 'var(--color-danger)' : line.level === 'warn' ? '#f59e0b' : undefined }}>{line.text}</div>
            )) : 'No output yet.'}
          </pre>
        )}
      </div>
    </div>
  );
}
