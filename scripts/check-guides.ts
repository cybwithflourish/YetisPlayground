// SPDX-License-Identifier: GPL-3.0-only
// Compiles every guide (and each checkpoint/solution file set) and runs its #[test] functions with the
// same in-browser Move builder yp. uses. Needs network access to fetch the pinned Sui framework.
// Usage: npx tsx scripts/check-guides.ts [guide-id ...]

import { compilePackage } from '../src/lib/compiler';
import { runMoveTests } from '../src/lib/move-runner';
import { guideFileSets } from '../src/lib/tutorials';

async function main() {
  const only = process.argv.slice(2);
  let failed = 0;
  for (const { id, label, files } of guideFileSets()) {
    if (only.length && !only.includes(id)) continue;
    const build = await compilePackage(files, { network: 'testnet' });
    if (!build.success) {
      failed += 1;
      console.log('FAIL build ' + id + ' [' + label + ']\n' + (build.error ?? build.diagnostics.join('\n')));
      continue;
    }
    const tests = await runMoveTests(files, { network: 'testnet' });
    if ('error' in tests || !tests.passed) {
      failed += 1;
      console.log('FAIL test ' + id + ' [' + label + ']\n' + ('error' in tests ? tests.error : tests.output));
      continue;
    }
    const count = /Total tests: (\d+)/.exec(tests.output.replace(/\u001b\[[0-9;]*m/g, ''))?.[1] ?? '?';
    console.log('ok ' + id + ' [' + label + '] ' + build.modules?.length + ' module(s), ' + count + ' test(s) passed' + (build.diagnostics.some((d) => /warning/i.test(d)) ? ' (warnings)' : ''));
  }
  console.log(failed ? failed + ' guide build(s) failed' : 'all guides compile and pass');
  process.exit(failed ? 1 : 0);
}

void main();
