// SPDX-License-Identifier: GPL-3.0-only

// Builds the modules the full-stack preview, API routes and TS tests import at run time
// (React, @mysten/sui parts, the dApp Kit bridge and the test API) into public/yp-runtime/.
// They load only when a full-stack project opens its preview or runs TS tests.

import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'package.json'));
const outdir = path.join(root, 'public', 'yp-runtime');
const entriesDir = path.join(root, 'node_modules', '.yp-runtime-entries');
const runtimeSrc = path.join(root, 'src', 'preview-runtime');

function newest(dir) {
  let time = 0;
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const stat = statSync(full);
    time = Math.max(time, stat.isDirectory() ? newest(full) : stat.mtimeMs);
  }
  return time;
}

const marker = path.join(outdir, '.built');
if (!process.argv.includes('--force') && existsSync(marker)) {
  const inputs = Math.max(newest(runtimeSrc), statSync(fileURLToPath(import.meta.url)).mtimeMs);
  if (statSync(marker).mtimeMs > inputs) process.exit(0);
}

const { build } = await import('esbuild');

function reexportCjs(specifier) {
  const mod = require(specifier);
  const names = Object.keys(mod).filter((name) => /^[A-Za-z_$][\w$]*$/.test(name) && name !== 'default');
  return 'import * as M from ' + JSON.stringify(specifier) + ';\n'
    + 'const D = M.default ?? M;\n'
    + names.map((name) => 'export const ' + name + ' = D.' + name + ';').join('\n')
    + '\nexport default D;\n';
}

rmSync(entriesDir, { recursive: true, force: true });
mkdirSync(entriesDir, { recursive: true });
const entries = {
  'react': reexportCjs('react'),
  'react-jsx-runtime': reexportCjs('react/jsx-runtime'),
  'react-dom': reexportCjs('react-dom'),
  'react-dom-client': reexportCjs('react-dom/client'),
  'sui-transactions': "export * from '@mysten/sui/transactions';\n",
  'sui-grpc': "export * from '@mysten/sui/grpc';\n",
  'sui-utils': "export * from '@mysten/sui/utils';\n",
  'sui-bcs': "export * from '@mysten/sui/bcs';\n",
  'sui-client': "export * from '@mysten/sui/client';\n",
};
const entryPoints = {};
for (const [name, source] of Object.entries(entries)) {
  const file = path.join(entriesDir, name + '.mjs');
  writeFileSync(file, source);
  entryPoints[name] = file;
}
for (const name of ['yp-dapp-kit', 'yp-test', 'worker-tests', 'worker-api']) {
  entryPoints[name] = path.join(runtimeSrc, name + '.ts');
}

rmSync(outdir, { recursive: true, force: true });
await build({
  entryPoints,
  outdir,
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  legalComments: 'none',
  chunkNames: 'chunk-[hash]',
  define: { 'process.env.NODE_ENV': '"production"' },
  nodePaths: [path.join(root, 'node_modules')],
  logLevel: 'warning',
});
writeFileSync(marker, new Date().toISOString());
console.log('Built preview runtime into public/yp-runtime');
