// SPDX-License-Identifier: GPL-3.0-only

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'node_modules/@zktx.io/sui-move-builder/dist/index.js');

let src = readFileSync(file, 'utf8');
const original = src;

src = src.replaceAll('let o=rootFiles["Move.toml"]', 'let o=s["Move.toml"]');

if (!src.includes('async loadFromLockfileV4(e,t,s,rootPackage){')) {
  src = src.replaceAll(
    'async loadFromLockfileV4(e,t,s){',
    'async loadFromLockfileV4(e,t,s,rootPackage){',
  );
}

if (!src.includes('this.loadFromLockfileV4(e,o,s,t)')) {
  src = src.replaceAll('this.loadFromLockfileV4(e,o,s)', 'this.loadFromLockfileV4(e,o,s,t)');
}

src = src.replaceAll(
  'git/trees/${s}?recursive=1',
  'git/trees/${encodeURIComponent(s)}?recursive=1',
);

if (!src.includes('if(n==="."||n==="./")n=""')) {
  src = src.replaceAll(
    'if(p)return{}}let l={},f=[];for(let g of r.tree)',
    'if(p)return{}}if(n==="."||n==="./")n="";let l={},f=[];for(let g of r.tree)',
  );
}

if (!src.includes('application/vnd.github.raw')) {
  src = src.replaceAll(
    'if(!i.ok)return null;let c=await i.text();return this.cache.set(t,c),c',
    'if(!i.ok){if(t.startsWith("https://raw.githubusercontent.com/")){let u=new URL(t).pathname.split("/").filter(Boolean),api=`https://api.github.com/repos/${u[0]}/${u[1]}/contents/${u.slice(3).map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(u[2])}`,headers={Accept:"application/vnd.github.raw",...s},alt=await fetch(api,{headers});if(alt.ok){let c=await alt.text();return this.cache.set(t,c),c}}return null}let c=await i.text();return this.cache.set(t,c),c',
  );
}

src = src.replaceAll(
  'let o=s["Move.toml"];if(o&&t.move?.manifest_digest&&await this.computeManifestDigest(o)!==t.move.manifest_digest)return!1;',
  'let o=s["Move.toml"];',
);

if (!src.includes('"root"in r.source){i.set(d,rootPackage)')) {
  src = src.replaceAll(
    'if(!l)continue;let f=await this.fetchFromSource(l);if(!f)return!1;',
    'if(!l)continue;if("root"in r.source){i.set(d,rootPackage);c.set(rootPackage.manifest.name,rootPackage);this.packageFiles.set(rootPackage.manifest.name,s);continue}let f=await this.fetchFromSource(l);if(!f)return!1;',
  );
}

src = src.replaceAll(
  'let m=l.dependencies.get(f);m&&e.addDependency(l.id.name,p.id.name,m)',
  'let m=l.dependencies.get(f)||{source:{type:"local"}};e.addDependency(l.id.name,p.id.name,m)',
);

if (src === original) {
  console.log('sui-move-builder patch already applied');
} else {
  writeFileSync(file, src);
  console.log('patched sui-move-builder');
}

const landed = !src.includes('rootFiles')
  && src.includes('async loadFromLockfileV4(e,t,s,rootPackage){')
  && src.includes('"root"in r.source){i.set(d,rootPackage)')
  && src.includes('e.addDependency(l.id.name,p.id.name,m)')
  && src.includes('if(n==="."||n==="./")n=""')
  && src.includes('application/vnd.github.raw');
if (!landed) {
  console.error('sui-move-builder patch did not land');
  process.exit(1);
}
