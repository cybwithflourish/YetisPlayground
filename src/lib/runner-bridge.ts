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
 * Defensively accepts the first valid URL if a comma-separated list was accidentally configured.
 * Null when neither applies, so the UI can explain how to set it up.
 */
export function runnerUrl(env: { NEXT_PUBLIC_RUNNER_URL?: string; NODE_ENV?: string } = {
  NEXT_PUBLIC_RUNNER_URL: process.env.NEXT_PUBLIC_RUNNER_URL,
  NODE_ENV: process.env.NODE_ENV,
}): string | null {
  const configured = env.NEXT_PUBLIC_RUNNER_URL?.trim();
  if (configured) {
    for (const part of configured.split(',')) {
      const candidate = part.trim();
      if (!candidate || /\s/.test(candidate)) continue;
      if (normalizeOrigin(candidate)) return candidate.replace(/\/+$/, '');
    }
  }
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
  win?: Pick<Window, 'open' | 'addEventListener' | 'removeEventListener' | 'setInterval' | 'clearInterval'> & {
    document?: Pick<Document, 'createElement'> & { body?: Pick<HTMLElement, 'appendChild'> | null };
  };
}

/**
 * Opens the runner's non-isolated bridge page in a new tab so window.opener stays intact, hands it
 * the project, and mounts a hidden relay iframe so edits and sync-back continue after the runner
 * switches to its cross-origin isolated page.
 */
export function openRunner(options: OpenRunnerOptions): RunnerSession | null {
  const host = options.win ?? window;
  const baseUrl = runnerUrl({ NEXT_PUBLIC_RUNNER_URL: options.url, NODE_ENV: 'production' });
  const origin = baseUrl ? normalizeOrigin(baseUrl) : null;
  if (!baseUrl || !origin) return null;
  const session = newSessionId();
  const target = host.open(baseUrl + '/bridge.html#session=' + session, '_blank');
  if (!target) return null;

  let relayFrame: HTMLIFrameElement | null = null;
  const doc = host.document;
  if (doc && doc.body) {
    const frame = doc.createElement('iframe');
    frame.src = baseUrl + '/bridge.html?relay=1#session=' + session;
    frame.style.display = 'none';
    frame.setAttribute('aria-hidden', 'true');
    frame.setAttribute('tabindex', '-1');
    doc.body.appendChild(frame);
    relayFrame = frame;
  }

  let loaded = false;
  let snapshot: RunnerFileMap = { ...options.files };
  const postTo = (receiver: Window | null | undefined, message: RunnerMessage) => {
    if (!receiver) return;
    try {
      receiver.postMessage(message, origin);
    } catch {
      // Receiver navigated away or closed.
    }
  };
  const postUpdate = (message: RunnerMessage) => {
    if (relayFrame?.contentWindow) {
      postTo(relayFrame.contentWindow, message);
    } else if (!target.closed) {
      postTo(target, message);
    }
  };
  options.onState?.('waiting');

  const onMessage = (event: MessageEvent) => {
    if (event.origin !== origin) return;
    const fromTarget = event.source === target;
    const fromRelay = Boolean(relayFrame?.contentWindow && event.source === relayFrame.contentWindow);
    if (!fromTarget && !fromRelay) return;
    if (!isRunnerMessage(event.data) || event.data.session !== session) return;
    const message = event.data;
    if (message.type === 'yp:runner:ready') {
      loaded = true;
      postTo(event.source as Window, {
        type: 'yp:runner:load',
        version: RUNNER_PROTOCOL_VERSION,
        session,
        name: options.name,
        files: snapshot,
      });
    } else if (message.type === 'yp:runner:status') {
      if (message.state === 'stopped' && message.detail === 'Runner tab closed.') {
        close();
        return;
      }
      options.onState?.(message.state, message.detail);
    } else if (message.type === 'yp:runner:sync-back') {
      snapshot = { ...snapshot, ...message.upserts };
      for (const path of message.deletes) delete snapshot[path];
      options.onSyncBack?.({ upserts: message.upserts, deletes: message.deletes });
    }
  };
  host.addEventListener('message', onMessage as EventListener);
  const timer = host.setInterval(() => {
    // Once loaded, bridge.html navigates to the COOP-isolated runner, which makes target.closed
    // true in the opener even though the runner tab is alive. Only watch target.closed while
    // waiting on bridge.html or when no relay iframe exists.
    if ((!loaded || !relayFrame) && target.closed) close();
  }, 1000);

  let open = true;
  function close() {
    if (!open) return;
    open = false;
    host.removeEventListener('message', onMessage as EventListener);
    host.clearInterval(timer);
    if (relayFrame) {
      relayFrame.remove();
      relayFrame = null;
    }
    options.onState?.('closed');
  }

  return {
    session,
    update(files) {
      if (!open || ((!loaded || !relayFrame) && target.closed)) {
        close();
        return false;
      }
      const delta = fileDelta(snapshot, files);
      snapshot = { ...files };
      if (!loaded || (Object.keys(delta.upserts).length === 0 && delta.deletes.length === 0)) return true;
      postUpdate({ type: 'yp:runner:file-update', version: RUNNER_PROTOCOL_VERSION, session, ...delta });
      return true;
    },
    isOpen: () => open && (relayFrame ? loaded || !target.closed : !target.closed),
    close() {
      close();
    },
  };
}
