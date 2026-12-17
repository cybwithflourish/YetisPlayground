// SPDX-License-Identifier: GPL-3.0-only

import { resolve } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';

/**
 * WebContainers need SharedArrayBuffer, so the runner page is cross-origin isolated.
 * /bridge.html (project handoff) and /webcontainer/connect/* (preview reconnect) must NOT be
 * cross-origin isolated so window.opener is preserved.
 */
function isUnisolatedPath(url: string | undefined): boolean {
  const path = (url ?? '/').split('?')[0];
  return path === '/bridge.html' || path === '/connect.html' || path.startsWith('/webcontainer/connect/');
}

function applyHeaders(req: IncomingMessage, res: ServerResponse) {
  if (isUnisolatedPath(req.url)) {
    res.setHeader('Cross-Origin-Opener-Policy', 'unsafe-none');
    res.setHeader('Cross-Origin-Embedder-Policy', 'unsafe-none');
  } else {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
  }
}

function runnerHeadersAndRoutes(): Plugin {
  const middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    applyHeaders(req, res);
    const path = (req.url ?? '/').split('?')[0];
    if (path.startsWith('/webcontainer/connect/')) {
      req.url = '/connect.html';
    }
    next();
  };
  return {
    name: 'yp-runner-headers-and-routes',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig({
  plugins: [runnerHeadersAndRoutes()],
  server: { port: 5173, strictPort: true },
  preview: { port: 4173 },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        bridge: resolve(__dirname, 'bridge.html'),
        connect: resolve(__dirname, 'connect.html'),
      },
    },
  },
});
