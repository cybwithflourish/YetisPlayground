// SPDX-License-Identifier: GPL-3.0-only

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = path.join(root, 'node_modules/@zktx.io/sui-move-builder');

const bundles = [
  'dist/index.js',
  'dist/lite/index.js',
  'dist/lite/index.cjs',
  'dist/full/index.js',
  'dist/full/index.cjs',
  'dist/verification/index.js',
  'dist/verification/index.cjs',
].map((file) => path.join(pkg, file)).filter((file) => existsSync(file));

if (bundles.length === 0) {
  console.error('sui-move-builder bundle was not found');
  process.exit(1);
}

let changed = 0;
for (const file of bundles) {
  const original = readFileSync(file, 'utf8');
  const src = patchBundle(original);
  if (!landed(src)) {
    console.error(`sui-move-builder patch did not land in ${path.relative(root, file)}`);
    process.exit(1);
  }
  if (src !== original) {
    writeFileSync(file, src);
    changed += 1;
  }
}

console.log(changed === 0 ? 'sui-move-builder patch already applied' : 'patched sui-move-builder');

function patchBundle(src) {
  let next = src;
  if (next.includes('let o=rootFiles["Move.toml"]')) next = patchLegacy(next);
  next = patchTreeRev(next);
  next = patchDotSubdir(next);
  next = patchRawFallback(next);
  next = patchFetchRetry(next);
  return next;
}

/** 0.1.x minified compiler. Later releases moved this work into the Rust resolver. */
function patchLegacy(src) {
  let next = src.replaceAll('let o=rootFiles["Move.toml"]', 'let o=s["Move.toml"]');
  if (!next.includes('async loadFromLockfileV4(e,t,s,rootPackage){')) {
    next = next.replaceAll('async loadFromLockfileV4(e,t,s){', 'async loadFromLockfileV4(e,t,s,rootPackage){');
  }
  if (!next.includes('this.loadFromLockfileV4(e,o,s,t)')) {
    next = next.replaceAll('this.loadFromLockfileV4(e,o,s)', 'this.loadFromLockfileV4(e,o,s,t)');
  }
  if (!next.includes('if(n==="."||n==="./")n=""')) {
    next = next.replaceAll(
      'if(p)return{}}let l={},f=[];for(let g of r.tree)',
      'if(p)return{}}if(n==="."||n==="./")n="";let l={},f=[];for(let g of r.tree)',
    );
  }
  next = next.replaceAll(
    'let o=s["Move.toml"];if(o&&t.move?.manifest_digest&&await this.computeManifestDigest(o)!==t.move.manifest_digest)return!1;',
    'let o=s["Move.toml"];',
  );
  if (!next.includes('"root"in r.source){i.set(d,rootPackage)')) {
    next = next.replaceAll(
      'if(!l)continue;let f=await this.fetchFromSource(l);if(!f)return!1;',
      'if(!l)continue;if("root"in r.source){i.set(d,rootPackage);c.set(rootPackage.manifest.name,rootPackage);this.packageFiles.set(rootPackage.manifest.name,s);continue}let f=await this.fetchFromSource(l);if(!f)return!1;',
    );
  }
  next = next.replaceAll(
    'let m=l.dependencies.get(f);m&&e.addDependency(l.id.name,p.id.name,m)',
    'let m=l.dependencies.get(f)||{source:{type:"local"}};e.addDependency(l.id.name,p.id.name,m)',
  );
  return next;
}

/** Branch names such as framework/testnet must be one path segment. */
function patchTreeRev(src) {
  return src.replace(/git\/trees\/\$\{(\w+)\}(\?recursive=1)/g, (match, rev, rest) => {
    if (match.includes('encodeURIComponent')) return match;
    return `git/trees/\${encodeURIComponent(${rev})}${rest}`;
  });
}

/** A manifest subdir of "." is the repository root, not a folder named ".". */
function patchDotSubdir(src) {
  return src.replace(
    /relativePathForSubdir\((\w+),(\w+)\)\{if\(!\2\)return \1;/,
    (_match, filePath, subdir) => `relativePathForSubdir(${filePath},${subdir}){if(!${subdir}||${subdir}==="."||${subdir}==="./")return ${filePath};`,
  );
}

/** raw.githubusercontent.com is often blocked. The contents API with a raw accept header still works. */
function patchRawFallback(src) {
  return src.replace(
    /let (\w+)=await fetch\((\w+),\{headers:(\w+)\}\);if\(!\1\.ok\)return null;/g,
    (match, response, url, headers) => {
      if (match.includes('application/vnd.github.raw')) return match;
      return `let ${response}=await fetch(${url},{headers:${headers}});if(!${response}.ok){if(${url}.startsWith("https://raw.githubusercontent.com/")){let u=new URL(${url}).pathname.split("/").filter(Boolean),api=\`https://api.github.com/repos/\${u[0]}/\${u[1]}/contents/\${u.slice(3).map(encodeURIComponent).join("/")}?ref=\${encodeURIComponent(u[2])}\`,headers={Accept:"application/vnd.github.raw",...${headers}},alt=await fetch(api,{headers});if(alt.ok){let c=await alt.text();return this.cache.set(${url},c),c}}return null}`;
    },
  );
}

/**
 * A build pulls a few hundred framework files at once. One dropped connection or a 5xx/429 used to
 * fail the whole build with "Failed to fetch file: ...". Retry those up to three times with backoff.
 */
function patchFetchRetry(src) {
  return src.replace(
    /let (\w+)=await fetch\((\w+),\{headers:(\w+)\}\);if\(!\1\.ok\)\{if\(\2\.startsWith\("https:\/\/raw\.githubusercontent\.com\/"\)\)/g,
    (_match, response, url, headers) => `let ${response};for(let attempt$=0;;attempt$++){try{${response}=await fetch(${url},{headers:${headers}})}catch{${response}=null}if(${response}&&(${response}.ok||(${response}.status<500&&${response}.status!==429))||attempt$>=3)break;await new Promise(q=>setTimeout(q,300*2**attempt$))}if(!${response})return null;if(!${response}.ok){if(${url}.startsWith("https://raw.githubusercontent.com/"))`,
  );
}

function landed(src) {
  const legacy = src.includes('async loadFromLockfileV4(');
  const modern = src.includes('relativePathForSubdir(');
  if (!legacy && !modern) return false;
  if (src.includes('git/trees/${') && !src.includes('git/trees/${encodeURIComponent(')) return false;
  if (modern && !src.includes('==="./"')) return false;
  if (src.includes('async fetchContent(') && !src.includes('application/vnd.github.raw')) return false;
  if (src.includes('async fetchContent(') && !src.includes('attempt$>=3')) return false;
  if (legacy && src.includes('let o=rootFiles["Move.toml"]')) return false;
  if (legacy && !src.includes('"root"in r.source){i.set(d,rootPackage)')) return false;
  return true;
}
