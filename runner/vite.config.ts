// SPDX-License-Identifier: GPL-3.0-only

import { defineConfig } from 'vite';

/**
 * WebContainers need SharedArrayBuffer, so the runner page is cross-origin isolated.
 * credentialless (not require-corp) keeps third-party assets loading without CORP headers.
 * These headers live only on the runner, never on the main yp. app.
 */
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
};

export default defineConfig({
  server: { port: 5173, strictPort: true, headers: isolation },
  preview: { port: 4173, headers: isolation },
  build: { target: 'es2022', sourcemap: false },
});
