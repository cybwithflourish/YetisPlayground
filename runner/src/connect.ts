// SPDX-License-Identifier: GPL-3.0-only

import { setupConnect } from '@webcontainer/api/connect';
import './style.css';

const app = document.getElementById('app') as HTMLDivElement | null;

function show(title: string, body: string, showHome = false) {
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
  if (showHome) {
    const actions = document.createElement('div');
    actions.className = 'actions';
    const link = document.createElement('a');
    link.className = 'btn btn-primary';
    link.href = '/';
    link.style.display = 'inline-flex';
    link.style.alignItems = 'center';
    link.style.textDecoration = 'none';
    link.textContent = 'Open yp. runner';
    actions.append(link);
    card.append(actions);
  }
  main.append(card);
  app.append(main);
}

try {
  show('Connecting preview…', 'Reconnecting this tab to the running WebContainer.');
  setupConnect();
} catch (error) {
  const detail = error instanceof Error ? error.message : String(error);
  show(
    'Could not connect preview',
    'Open the preview from the running yp. runner tab in the same browser. (' + detail + ')',
    true,
  );
}
