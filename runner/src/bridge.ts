// SPDX-License-Identifier: GPL-3.0-only

import './style.css';
import { saveHandoff } from './handoff-store';
import {
  RUNNER_PROTOCOL_VERSION,
  isAllowedOrigin,
  isRunnerMessage,
  parseAllowedOrigins,
  type RunnerMessage,
} from './protocol';

const allowedOrigins = parseAllowedOrigins(import.meta.env.VITE_ALLOWED_ORIGINS);
const session = new URLSearchParams(location.hash.slice(1)).get('session') ?? '';
const isRelay = new URLSearchParams(location.search).get('relay') === '1';
const validSession = /^[A-Za-z0-9_-]{8,128}$/.test(session);
const app = document.getElementById('app') as HTMLDivElement | null;

function renderStatus(title: string, body: string, detail?: string) {
  if (!app) return;
  app.innerHTML = '';
  const main = document.createElement('main');
  main.className = 'screen';
  const card = document.createElement('div');
  card.className = 'card';
  const h1 = document.createElement('h1');
  h1.textContent = title;
  const p = document.createElement('p');
  p.textContent = body;
  card.append(h1, p);
  if (detail) {
    const reason = document.createElement('p');
    reason.className = 'reason';
    reason.textContent = detail;
    card.append(reason);
  }
  main.append(card);
  app.append(main);
}

if (!validSession) {
  if (!isRelay) location.replace('/');
} else if (isRelay) {
  // Hidden iframe relay: bridges postMessage from yp. <-> BroadcastChannel with the isolated runner tab.
  if (window.parent && window.parent !== window && typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel('yp-runner:' + session);
    let parentOrigin: string | null = null;

    const forwardToParent = (message: RunnerMessage) => {
      const targets = parentOrigin ? [parentOrigin] : allowedOrigins;
      for (const origin of targets) {
        try {
          window.parent.postMessage(message, origin);
        } catch {
          // Parent navigated away.
        }
      }
    };

    channel.addEventListener('message', (event: MessageEvent) => {
      const data: unknown = event.data;
      if (!isRunnerMessage(data) || data.session !== session) return;
      if (data.type === 'yp:runner:status' || data.type === 'yp:runner:sync-back') {
        forwardToParent(data);
      }
    });

    window.addEventListener('message', (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      if (!isAllowedOrigin(event.origin, allowedOrigins)) return;
      if (parentOrigin && event.origin !== parentOrigin) return;
      const data: unknown = event.data;
      if (!isRunnerMessage(data) || data.session !== session) return;
      parentOrigin = event.origin;
      if (data.type === 'yp:runner:file-update') {
        channel.postMessage(data);
      }
    });
  }
} else if (!window.opener) {
  location.replace('/#session=' + encodeURIComponent(session));
} else {
  // Non-isolated handoff page: receives the project via window.opener, stores it in IndexedDB,
  // then navigates to the cross-origin isolated runner at /#session=<id>.
  renderStatus(
    'Connecting to yp.',
    'Receiving your project files before starting Node…',
    'This tab will switch to the runner automatically.',
  );

  let received = false;

  const announceReady = () => {
    for (const origin of allowedOrigins) {
      try {
        (window.opener as Window).postMessage(
          { type: 'yp:runner:ready', version: RUNNER_PROTOCOL_VERSION, session },
          origin,
        );
      } catch {
        // Opener navigated away.
      }
    }
  };

  window.addEventListener('message', (event: MessageEvent) => {
    if (received || !window.opener || event.source !== window.opener) return;
    if (!isAllowedOrigin(event.origin, allowedOrigins)) return;
    const data: unknown = event.data;
    if (!isRunnerMessage(data) || data.session !== session) return;
    if (data.type !== 'yp:runner:load') return;
    received = true;
    void saveHandoff({
      session,
      name: data.name,
      files: data.files,
      root: data.root,
      parentOrigin: event.origin,
      savedAt: Date.now(),
    }).then(() => {
      location.replace('/#session=' + encodeURIComponent(session));
    });
  });

  announceReady();
  window.setTimeout(() => {
    if (!received) {
      renderStatus(
        'yp. did not connect',
        'This runner did not receive a project from the tab that opened it. Go back to yp. and press Run in Node again.',
        'Trusted sites: ' + allowedOrigins.join(', '),
      );
    }
  }, 8000);
}
