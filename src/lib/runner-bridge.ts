// SPDX-License-Identifier: GPL-3.0-only

import {
  RUNNER_PROTOCOL_VERSION,
  fileDelta,
  isRunnerMessage,
  newSessionId,
  nodeRoots,
  normalizeOrigin,
  type RunnerFileMap,
  type RunnerMessage,
  type RunnerState,
} from './runner-protocol';
import type { Project } from './types';

export * from './runner-protocol';

/** Where the runner lives in local dev (runner/: npm run dev). */
export const DEV_RUNNER_URL = 'http://localhost:5173';

/**
 * The runner URL: NEXT_PUBLIC_RUNNER_URL, or the local Vite dev server while yp. runs in development.
 * Null when neither applies, so the UI can explain how to set it up.
 */
export function runnerUrl(env: { NEXT_PUBLIC_RUNNER_URL?: string; NODE_ENV?: string } = {
  NEXT_PUBLIC_RUNNER_URL: process.env.NEXT_PUBLIC_RUNNER_URL,
  NODE_ENV: process.env.NODE_ENV,
}): string | null {
  const configured = env.NEXT_PUBLIC_RUNNER_URL?.trim();
  if (configured && normalizeOrigin(configured)) return configured.replace(/\/+$/, '');
  return env.NODE_ENV === 'development' ? DEV_RUNNER_URL : null;
}

/** True when a project has something for Node to run: a package.json, or a blank workspace. */
export function needsNode(project: Pick<Project, 'files' | 'workspace'>): boolean {
  return nodeRoots(project.files).length > 0 || project.workspace === 'general';
}

export interface RunnerSession {
  session: string;
  /** Sends changed files to the runner. Returns false once the runner tab is gone. */
  update(files: RunnerFileMap): boolean;
  isOpen(): boolean;
  close(): void;
}

export interface OpenRunnerOptions {
  url: string;
  name: string;
  files: RunnerFileMap;
  onState?: (state: RunnerState | 'waiting' | 'closed', detail?: string) => void;
  onSyncBack?: (delta: { upserts: RunnerFileMap; deletes: string[] }) => void;
  /** Injected in tests. */
  win?: Pick<Window, 'open' | 'addEventListener' | 'removeEventListener' | 'setInterval' | 'clearInterval'>;
}

/**
 * Opens the runner in a new tab and hands it the project once it says it is ready.
 * Messages are only accepted from the runner's origin and only for this session id.
 */
export function openRunner(options: OpenRunnerOptions): RunnerSession | null {
  const host = options.win ?? window;
  const origin = normalizeOrigin(options.url);
  if (!origin) return null;
  const session = newSessionId();
  const target = host.open(options.url + '#session=' + session, '_blank');
  if (!target) return null;

  let loaded = false;
  let snapshot: RunnerFileMap = { ...options.files };
  const post = (message: RunnerMessage) => target.postMessage(message, origin);
  options.onState?.('waiting');

  const onMessage = (event: MessageEvent) => {
    if (event.origin !== origin || event.source !== target || !isRunnerMessage(event.data) || event.data.session !== session) return;
    const message = event.data;
    if (message.type === 'yp:runner:ready') {
      loaded = true;
      post({ type: 'yp:runner:load', version: RUNNER_PROTOCOL_VERSION, session, name: options.name, files: snapshot });
    } else if (message.type === 'yp:runner:status') {
      options.onState?.(message.state, message.detail);
    } else if (message.type === 'yp:runner:sync-back') {
      snapshot = { ...snapshot, ...message.upserts };
      for (const path of message.deletes) delete snapshot[path];
      options.onSyncBack?.({ upserts: message.upserts, deletes: message.deletes });
    }
  };
  host.addEventListener('message', onMessage as EventListener);
  const timer = host.setInterval(() => {
    if (target.closed) close();
  }, 1000);

  let open = true;
  function close() {
    if (!open) return;
    open = false;
    host.removeEventListener('message', onMessage as EventListener);
    host.clearInterval(timer);
    options.onState?.('closed');
  }

  return {
    session,
    update(files) {
      if (!open || target.closed) {
        close();
        return false;
      }
      const delta = fileDelta(snapshot, files);
      snapshot = { ...files };
      if (!loaded || (Object.keys(delta.upserts).length === 0 && delta.deletes.length === 0)) return true;
      post({ type: 'yp:runner:file-update', version: RUNNER_PROTOCOL_VERSION, session, ...delta });
      return true;
    },
    isOpen: () => open && !target.closed,
    close() {
      close();
    },
  };
}
