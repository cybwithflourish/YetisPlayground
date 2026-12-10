// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mvrDependencies, withMvrAddresses } from './mvr';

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
