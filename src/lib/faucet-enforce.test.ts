// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { MIST_PER_SUI, MSG_COOLDOWN, MSG_INFLIGHT, PENDING_MS } from './faucet';
import { enforceDrip, readClaimGate, type FaucetSendResult } from './faucet-enforce';
import { updateClaims } from './faucet-store';

const limits = {
  dailyCapMist: BigInt(100) * MIST_PER_SUI,
  ipLimit: 3,
  ipSalt: 'file-test-salt',
};
const amount = BigInt(2) * MIST_PER_SUI;
const claimFile = path.join(process.cwd(), '.data', 'faucet-claims.test.json');

function address(byte: string): string {
  return `0x${byte.repeat(64)}`;
}

async function withFileStore(run: () => Promise<void>): Promise<void> {
  const previous = {
    DATABASE_URL: process.env.DATABASE_URL,
    VALKEY_URL: process.env.VALKEY_URL,
    REDIS_URL: process.env.REDIS_URL,
    FAUCET_CLAIM_FILE: process.env.FAUCET_CLAIM_FILE,
  };
  delete process.env.DATABASE_URL;
  delete process.env.VALKEY_URL;
  delete process.env.REDIS_URL;
  process.env.FAUCET_CLAIM_FILE = 'test';
  try {
    await run();
  } finally {
    restore('DATABASE_URL', previous.DATABASE_URL);
    restore('VALKEY_URL', previous.VALKEY_URL);
    restore('REDIS_URL', previous.REDIS_URL);
    restore('FAUCET_CLAIM_FILE', previous.FAUCET_CLAIM_FILE);
  }
}

function restore(name: 'DATABASE_URL' | 'VALKEY_URL' | 'REDIS_URL' | 'FAUCET_CLAIM_FILE', value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

describe('JSON claim file', () => {
  after(() => {
    rmSync(claimFile, { force: true });
  });

  it('drips once, blocks the next day, and clears a failed send', async () => {
    await withFileStore(async () => {
      const first = address('a');
      const sent = await enforceDrip({
        address: first,
        ip: '203.0.113.8',
        amount,
        limits,
        send: async () => ({ ok: true, digest: 'digest-1' }),
      });
      assert.equal(sent.status, 200);
      const gate = await readClaimGate(first);
      assert.equal(gate.state, 'wait');
      if (gate.state === 'wait') assert.equal(gate.inflight, false);

      const again = await enforceDrip({
        address: first,
        ip: '203.0.113.8',
        amount,
        limits,
        send: async () => ({ ok: true, digest: 'digest-2' }),
      });
      assert.equal(again.status, 429);
      if (again.status === 429) assert.equal(again.error, MSG_COOLDOWN);

      const second = address('b');
      const failed = await enforceDrip({
        address: second,
        ip: '203.0.113.8',
        amount,
        limits,
        send: async () => ({ ok: false, error: 'The drip did not land.' }),
      });
      assert.equal(failed.status, 502);
      const retried = await enforceDrip({
        address: second,
        ip: '203.0.113.8',
        amount,
        limits,
        send: async () => ({ ok: true, digest: 'digest-3' }),
      });
      assert.equal(retried.status, 200);
    });
  });

  it('keeps a fresh pending drip and lets a stale one through', async () => {
    await withFileStore(async () => {
      const fresh = address('c');
      await updateClaims(async (table) => {
        table[fresh] = { address: fresh, at: Date.now(), pending: true };
      });
      let called = false;
      const held = await enforceDrip({
        address: fresh,
        ip: '203.0.113.9',
        amount,
        limits,
        send: async () => {
          called = true;
          return { ok: true, digest: 'nope' };
        },
      });
      assert.equal(held.status, 409);
      if (held.status === 409) assert.equal(held.error, MSG_INFLIGHT);
      assert.equal(called, false);

      const stale = address('d');
      await updateClaims(async (table) => {
        table[stale] = { address: stale, at: Date.now() - PENDING_MS - 5, pending: true };
      });
      const replaced = await enforceDrip({
        address: stale,
        ip: '203.0.113.9',
        amount,
        limits,
        send: async () => ({ ok: true, digest: 'stale-ok' }),
      });
      assert.equal(replaced.status, 200);
    });
  });

  it('releases the claim when sending throws', async () => {
    await withFileStore(async () => {
      const recipient = address('e');
      const thrown: FaucetSendResult | { thrown: true } = { thrown: true };
      const failed = await enforceDrip({
        address: recipient,
        ip: 'unknown',
        amount,
        limits,
        send: async () => {
          if ('thrown' in thrown) throw new Error('network down');
          return thrown;
        },
      });
      assert.equal(failed.status, 502);
      if (failed.status === 502) assert.match(failed.error, /network down/);
      const retried = await enforceDrip({
        address: recipient,
        ip: 'unknown',
        amount,
        limits,
        send: async () => ({ ok: true, digest: 'after-throw' }),
      });
      assert.equal(retried.status, 200);
    });
  });
});
