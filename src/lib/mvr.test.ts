// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mvrDependencies, mvrPackageFromResponse, withMvrAddresses, withMvrGitSources } from './mvr';

const toml = `[dependencies]
payment_kit = { r.mvr = "@mysten/payment-kit" }
`;

describe('mvr addresses', () => {
  it('reads an external resolver dependency', () => {
    assert.deepEqual(mvrDependencies(toml), [{ name: 'payment_kit', mvr: '@mysten/payment-kit' }]);
  });

  it('adds the resolved address and leaves a real address alone', () => {
    const withSection = withMvrAddresses(toml, { payment_kit: '0xabc' });
    assert.match(withSection, /\[addresses\]\npayment_kit = "0xabc"/);
    const replaced = withMvrAddresses(`${withSection}\n`, { payment_kit: '0xdef' });
    assert.equal(replaced.includes('0xdef'), false);
    const zeroed = withMvrAddresses('[addresses]\npayment_kit = "0x0"\n', { payment_kit: '0xabc' });
    assert.match(zeroed, /payment_kit = "0xabc"/);
  });
});

describe('mvr git sources', () => {
  const response = {
    package_address: '0x7e069abe383e80d32f2aec17b3793da82aabc8c2edf84abbf68dd7b719e71497',
    git_info: { repository_url: 'https://github.com/MystenLabs/sui-payment-kit', path: '', tag: 'v1' },
  };

  it('reads the source repo the registry records', () => {
    assert.deepEqual(mvrPackageFromResponse('@mysten/payment-kit', response), {
      address: response.package_address,
      source: { git: 'https://github.com/MystenLabs/sui-payment-kit', rev: 'v1' },
    });
    const nested = mvrPackageFromResponse('@x/y', { ...response, git_info: { ...response.git_info, path: './packages/y/' } });
    assert.deepEqual(nested.source, { git: 'https://github.com/MystenLabs/sui-payment-kit', rev: 'v1', subdir: 'packages/y' });
  });

  it('has no source without git info and rejects a missing address', () => {
    assert.deepEqual(mvrPackageFromResponse('@x/y', { package_address: '0x1', git_info: null }), { address: '0x1' });
    assert.throws(() => mvrPackageFromResponse('@x/y', {}), /no package address/);
  });

  it('rewrites an r.mvr dependency into a git dependency the builder can fetch', () => {
    const manifest = `[package]\nname = "suioutkit"\n\n[dependencies]\npayment_kit = { r.mvr = "@mysten/payment-kit" }\nother = { r.mvr = "@x/other" }\n`;
    const next = withMvrGitSources(manifest, {
      payment_kit: { git: 'https://github.com/MystenLabs/sui-payment-kit', rev: 'v1' },
    });
    assert.match(next, /^payment_kit = \{ git = "https:\/\/github.com\/MystenLabs\/sui-payment-kit", rev = "v1" \}$/m);
    assert.match(next, /^other = \{ r\.mvr = "@x\/other" \}$/m);
    assert.equal(next.includes('r.mvr = "@mysten/payment-kit"'), false);
    const withSubdir = withMvrGitSources(manifest, { payment_kit: { git: 'https://github.com/a/b', rev: 'v2', subdir: 'move' } });
    assert.match(withSubdir, /payment_kit = \{ git = "https:\/\/github.com\/a\/b", subdir = "move", rev = "v2" \}/);
  });
});
