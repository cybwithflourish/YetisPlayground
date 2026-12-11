// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DAY_MS, MIN_FAUCET_RESERVE_MIST, PENDING_MS, claimDecision, faucetReserveOk, formatMist, formatWait, parseFaucetAmount } from './faucet';

describe('claimDecision', () => {
  const now = 1_700_000_000_000;

  it('allows a first request and a request after 24 hours', () => {
    assert.deepEqual(claimDecision(undefined, now), { ok: true });
    assert.deepEqual(claimDecision({ address: '0x1', at: now - DAY_MS }, now), { ok: true });
  });

  it('blocks a second request inside the day', () => {
    assert.deepEqual(claimDecision({ address: '0x1', at: now - 60_000, digest: 'abc' }, now), {
      ok: false,
      nextAt: now - 60_000 + DAY_MS,
    });
  });

  it('holds a fresh in-flight drip and frees a stale one', () => {
    assert.equal(claimDecision({ address: '0x1', at: now - 1_000, pending: true }, now).ok, false);
    assert.deepEqual(claimDecision({ address: '0x1', at: now - PENDING_MS - 1, pending: true }, now), { ok: true });
  });
});

describe('faucet formatting', () => {
  it('formats mist and the wait', () => {
    assert.equal(formatMist(BigInt('1000000000')), '1');
    assert.equal(formatMist('1500000000'), '1.5');
    assert.equal(formatWait(3_600_000 + 120_000), '1h 2m');
    assert.equal(formatWait(24 * 60 * 60 * 1000), '24h');
  });

  it('rejects a zero drip amount', () => {
    assert.equal(parseFaucetAmount(undefined), BigInt('1000000000'));
    assert.throws(() => parseFaucetAmount('0'), /positive integer/);
  });

  it('requires the faucet wallet to hold at least 3 SUI', () => {
    assert.equal(faucetReserveOk(MIN_FAUCET_RESERVE_MIST), true);
    assert.equal(faucetReserveOk(MIN_FAUCET_RESERVE_MIST - BigInt(1)), false);
  });
});
