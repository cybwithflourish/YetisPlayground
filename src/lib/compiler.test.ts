// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { failureMessage, prepareBuildFiles, withFrameworkRetry } from './compiler';

const SUI = 'Sui = { git = "https://github.com/MystenLabs/sui.git", subdir = "crates/sui-framework/packages/sui-framework", rev = "framework/testnet" }';
const IMPLICIT = 'The `Sui` dependency is implicitly provided and should not be defined in your manifest.';

describe('withFrameworkRetry', () => {
  it('builds again with the framework implicit when the builder asks for it', async () => {
    const seen: string[] = [];
    const files = { 'Move.toml': `[dependencies]\n${SUI}\npayment_kit = { git = "https://github.com/MystenLabs/sui-payment-kit", rev = "v1" }\n` };
    const { result, notes } = await withFrameworkRetry(files, async (input) => {
      seen.push(input['Move.toml']);
      return input['Move.toml'].includes('Sui =') ? { error: IMPLICIT, category: 'input_validation' } : { ok: true };
    });
    assert.deepEqual(result, { ok: true });
    assert.equal(seen.length, 2);
    assert.match(seen[1], /payment_kit = /);
    assert.equal(notes.length, 1);
  });

  it('runs once for other errors and for successes', async () => {
    let calls = 0;
    const failure = await withFrameworkRetry({ 'Move.toml': `[dependencies]\n${SUI}\n` }, async () => {
      calls += 1;
      return { error: 'unbound module', category: 'compile' };
    });
    assert.equal(calls, 1);
    assert.deepEqual(failure.notes, []);
    assert.equal(failureMessage(failure.result as { error: string; category?: string }), 'compile: unbound module');
  });
});

describe('prepareBuildFiles', () => {
  it('does not name MoveStdlib or Sui for a package that leaves them implicit', async () => {
    const toml = '[package]\nname = "demo"\nedition = "2024"\n\n[addresses]\ndemo = "0x0"\n';
    const prepared = await prepareBuildFiles({ 'Move.toml': toml, 'sources/a.move': 'module demo::a;' }, { network: 'testnet' });
    assert.equal(prepared.files['Move.toml'], toml);
    assert.deepEqual(prepared.notes, []);
  });

  it('pins framework/mainnet to the testnet tag on a testnet build', async () => {
    const toml = `[dependencies]\n${SUI.replace('framework/testnet', 'framework/mainnet')}\n`;
    const prepared = await prepareBuildFiles({ 'Move.toml': toml }, { network: 'testnet' });
    assert.match(prepared.files['Move.toml'], /rev = "testnet-v1\.73\.1"/);
  });
});
