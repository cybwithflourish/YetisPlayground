// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, it } from 'node:test';
import pg from 'pg';
import Redis from 'ioredis';
import { hashClientIp, MIST_PER_SUI, MSG_COOLDOWN, MSG_DAILY_CAP, MSG_INFLIGHT, MSG_IP_LIMIT, MSG_STORE } from './faucet';
import { applyMigrations } from './db-migrate';
import { enforceDrip, readClaimGate } from './faucet-enforce';
import { closePool, getPool } from './pg';
import { acquireAddressLock, closeValkey, getValkey, lockKey, releaseAddressLock } from './valkey';

// Local Compose defaults. DATABASE_URL is ignored so a shell pointed at Aiven cannot be migrated or truncated.
const PG_URL = process.env.FAUCET_TEST_DATABASE_URL?.trim() || 'postgres://faucet:faucet@127.0.0.1:5432/faucet';
const VALKEY = process.env.FAUCET_TEST_VALKEY_URL?.trim() || 'redis://127.0.0.1:6379';

const amount = BigInt(2) * MIST_PER_SUI;
const openLimits = {
  dailyCapMist: BigInt(100) * MIST_PER_SUI,
  ipLimit: 100,
  ipSalt: 'integration-salt',
};

let services = false;
let tail: Promise<void> = Promise.resolve();

function serial(name: string, fn: () => Promise<void>) {
  const previous = tail;
  let release: () => void = () => undefined;
  tail = new Promise<void>((resolve) => {
    release = resolve;
  });
  it(name, async (t) => {
    await previous;
    try {
      if (!services) {
        t.skip('Postgres or Valkey is not reachable');
        return;
      }
      await fn();
    } finally {
      release();
    }
  });
}

function suiAddress(): string {
  return `0x${randomBytes(32).toString('hex')}`;
}

async function probePg(url: string): Promise<boolean> {
  const pool = new pg.Pool({ connectionString: url, connectionTimeoutMillis: 1500, max: 1 });
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    await pool.end();
  }
}

async function probeValkey(url: string): Promise<boolean> {
  const client = new Redis(url, {
    connectTimeout: 1000,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    lazyConnect: true,
    retryStrategy: () => null,
  });
  client.on('error', () => {
    // connect() rejects too. This keeps a closed port from printing an unhandled error.
  });
  try {
    await client.connect();
    return (await client.ping()) === 'PONG';
  } catch {
    return false;
  } finally {
    client.disconnect();
  }
}

async function resetStore(): Promise<void> {
  const pool = getPool();
  if (!pool) throw new Error('Postgres pool is not configured.');
  await pool.query('TRUNCATE faucet_claims, faucet_requests RESTART IDENTITY');
  const redis = getValkey();
  if (!redis) return;
  try {
    const keys = await redis.keys('yp:faucet:*');
    if (keys.length > 0) await redis.del(...keys);
  } catch {
    // Valkey is optional for a reset. Postgres is the table being cleared.
  }
}

function okSend(digest: string, wait?: Promise<void>) {
  return async () => {
    if (wait) await wait;
    return { ok: true as const, digest };
  };
}

before(async () => {
  const postgresUp = await probePg(PG_URL);
  const valkeyUp = await probeValkey(VALKEY);
  services = postgresUp && valkeyUp;
  if (!services) {
    console.log('Skipping faucet integration tests: Postgres or Valkey is not reachable.');
    return;
  }
  process.env.DATABASE_URL = PG_URL;
  process.env.VALKEY_URL = VALKEY;
  delete process.env.REDIS_URL;
  await closePool();
  closeValkey();
});

after(async () => {
  await closePool();
  closeValkey();
});

serial('migrations apply once and record schema_migrations', async () => {
  const pool = getPool();
  assert.ok(pool);
  await pool.query('DROP TABLE IF EXISTS faucet_requests, faucet_claims, schema_migrations CASCADE');
  const directory = new URL('../../db/migrations', import.meta.url);
  const first = await applyMigrations(pool, directory.pathname);
  assert.deepEqual(first.applied, ['001_faucet.sql']);
  const tables = await pool.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name IN ('faucet_claims', 'faucet_requests', 'schema_migrations')
     ORDER BY table_name`,
  );
  assert.deepEqual(tables.rows.map((row) => row.table_name), ['faucet_claims', 'faucet_requests', 'schema_migrations']);
  await pool.query(
    `INSERT INTO faucet_claims (address, claimed_at, pending, amount_mist)
     VALUES ('0xkeep', now(), false, $1)`,
    [amount.toString()],
  );
  const second = await applyMigrations(pool, directory.pathname);
  assert.deepEqual(second.applied, []);
  assert.deepEqual(second.skipped, ['001_faucet.sql']);
  const kept = await pool.query('SELECT address FROM faucet_claims WHERE address = $1', ['0xkeep']);
  assert.equal(kept.rowCount, 1);
  const recorded = await pool.query('SELECT count(*)::int AS n FROM schema_migrations');
  assert.equal(Number(recorded.rows[0].n), 1);
});

serial('atomic claim allows one drip per address each 24 hours', async () => {
  await resetStore();
  const pool = getPool();
  assert.ok(pool);
  const recipient = suiAddress();
  const first = await enforceDrip({
    address: recipient,
    ip: '203.0.113.20',
    amount,
    limits: openLimits,
    send: okSend('digest-1'),
  });
  assert.equal(first.status, 200);
  const stored = await pool.query<{ ip_hash: string }>(
    'SELECT ip_hash FROM faucet_requests WHERE address = $1',
    [recipient],
  );
  assert.equal(stored.rows[0]?.ip_hash, hashClientIp('203.0.113.20', openLimits.ipSalt));
  assert.notEqual(stored.rows[0]?.ip_hash, '203.0.113.20');
  const gate = await readClaimGate(recipient);
  assert.equal(gate.state, 'wait');
  if (gate.state === 'wait') assert.equal(gate.inflight, false);

  const second = await enforceDrip({
    address: recipient,
    ip: '203.0.113.21',
    amount,
    limits: openLimits,
    send: okSend('digest-2'),
  });
  assert.equal(second.status, 429);
  if (second.status === 429) assert.equal(second.error, MSG_COOLDOWN);

  await pool.query(
    `UPDATE faucet_claims SET claimed_at = now() - interval '25 hours', pending = false WHERE address = $1`,
    [recipient],
  );
  const aged = await enforceDrip({
    address: recipient,
    ip: '203.0.113.22',
    amount,
    limits: openLimits,
    send: okSend('digest-3'),
  });
  assert.equal(aged.status, 200);

  const fresh = suiAddress();
  await pool.query(
    `INSERT INTO faucet_claims (address, claimed_at, pending, amount_mist, claim_token)
     VALUES ($1, now() - interval '30 seconds', true, $2, 'fresh')`,
    [fresh, amount.toString()],
  );
  const inflight = await enforceDrip({
    address: fresh,
    ip: '203.0.113.23',
    amount,
    limits: openLimits,
    lock: false,
    send: okSend('should-not-send'),
  });
  assert.equal(inflight.status, 409);
  if (inflight.status === 409) assert.equal(inflight.error, MSG_INFLIGHT);

  const stale = suiAddress();
  await pool.query(
    `INSERT INTO faucet_claims (address, claimed_at, pending, amount_mist, claim_token)
     VALUES ($1, now() - interval '3 minutes', true, $2, 'stale')`,
    [stale, amount.toString()],
  );
  const taken = await enforceDrip({
    address: stale,
    ip: '203.0.113.24',
    amount,
    limits: openLimits,
    send: okSend('stale-taken'),
  });
  assert.equal(taken.status, 200);
});

serial('one address cannot take two claims at the same time', async () => {
  await resetStore();
  const recipient = suiAddress();
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started = 0;
  const first = enforceDrip({
    address: recipient,
    ip: '203.0.113.30',
    amount,
    limits: openLimits,
    lock: false,
    send: async () => {
      started += 1;
      await gate;
      return { ok: true, digest: 'race-a' };
    },
  });
  const second = enforceDrip({
    address: recipient,
    ip: '203.0.113.31',
    amount,
    limits: openLimits,
    lock: false,
    send: async () => {
      started += 1;
      await gate;
      return { ok: true, digest: 'race-b' };
    },
  });
  const loser = await Promise.race([
    first.then((result) => result.status === 200 ? new Promise<never>(() => undefined) : result),
    second.then((result) => result.status === 200 ? new Promise<never>(() => undefined) : result),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('concurrent claim timed out')), 4000)),
  ]);
  assert.equal(loser.status, 409);
  if (loser.status === 409) assert.equal(loser.error, MSG_INFLIGHT);
  release();
  const results = await Promise.all([first, second]);
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
  assert.equal(started, 1);
  const pool = getPool();
  assert.ok(pool);
  const sent = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM faucet_requests WHERE address = $1 AND status = 'sent'`,
    [recipient],
  );
  assert.equal(Number(sent.rows[0]?.n), 1);
});

serial('valkey lock blocks a second drip and expires the key on release', async () => {
  await resetStore();
  const recipient = suiAddress();
  const first = await acquireAddressLock(recipient);
  assert.equal(first.state, 'acquired');
  if (first.state !== 'acquired') return;
  const redis = getValkey();
  assert.ok(redis);
  const ttl = await redis.pttl(lockKey(recipient));
  assert.ok(ttl > 100_000 && ttl <= 120_000);
  await releaseAddressLock(recipient, 'someone-else');
  const still = await acquireAddressLock(recipient);
  assert.equal(still.state, 'busy');
  await releaseAddressLock(recipient, first.token);
  const again = await acquireAddressLock(recipient);
  assert.equal(again.state, 'acquired');
  if (again.state === 'acquired') await releaseAddressLock(recipient, again.token);
  assert.ok((await redis.pttl(lockKey(recipient))) < 0);

  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started = 0;
  const running = enforceDrip({
    address: recipient,
    ip: '203.0.113.40',
    amount,
    limits: openLimits,
    send: async () => {
      started += 1;
      await gate;
      return { ok: true, digest: 'locked' };
    },
  });
  for (let i = 0; i < 50 && started === 0; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(started, 1);
  const heldTtl = await redis.pttl(lockKey(recipient));
  assert.ok(heldTtl > 0 && heldTtl <= 120_000);
  const blocked = await enforceDrip({
    address: recipient,
    ip: '203.0.113.41',
    amount,
    limits: openLimits,
    send: okSend('blocked'),
  });
  assert.equal(blocked.status, 409);
  if (blocked.status === 409) assert.equal(blocked.error, MSG_INFLIGHT);
  release();
  const finished = await running;
  assert.equal(finished.status, 200);
  assert.ok((await redis.pttl(lockKey(recipient))) < 0);
});

serial('per-IP hourly limit and the postgres fallback', async () => {
  await resetStore();
  const limits = { ...openLimits, ipLimit: 3 };
  const ip = '203.0.113.50';
  for (let i = 0; i < 3; i += 1) {
    const result = await enforceDrip({
      address: suiAddress(),
      ip,
      amount,
      limits,
      send: okSend(`ip-${i}`),
    });
    assert.equal(result.status, 200);
  }
  const limited = await enforceDrip({
    address: suiAddress(),
    ip,
    amount,
    limits,
    send: okSend('ip-blocked'),
  });
  assert.equal(limited.status, 429);
  if (limited.status === 429) assert.equal(limited.error, MSG_IP_LIMIT);
  const other = await enforceDrip({
    address: suiAddress(),
    ip: '203.0.113.51',
    amount,
    limits,
    send: okSend('other-ip'),
  });
  assert.equal(other.status, 200);

  const previous = process.env.VALKEY_URL;
  process.env.VALKEY_URL = 'redis://127.0.0.1:6399';
  closeValkey();
  try {
    await resetStore();
    const fallbackIp = '198.51.100.8';
    for (let i = 0; i < 3; i += 1) {
      const result = await enforceDrip({
        address: suiAddress(),
        ip: fallbackIp,
        amount,
        limits,
        send: okSend(`fallback-${i}`),
      });
      assert.equal(result.status, 200);
    }
    const blocked = await enforceDrip({
      address: suiAddress(),
      ip: fallbackIp,
      amount,
      limits,
      send: okSend('fallback-blocked'),
    });
    assert.equal(blocked.status, 429);
    if (blocked.status === 429) assert.equal(blocked.error, MSG_IP_LIMIT);
  } finally {
    process.env.VALKEY_URL = previous;
    closeValkey();
  }
});

serial('global daily cap counts pending sends and ignores old or failed rows', async () => {
  await resetStore();
  const pool = getPool();
  assert.ok(pool);
  const limits = { ...openLimits, dailyCapMist: amount };
  await pool.query(
    `INSERT INTO faucet_requests (address, ip_hash, amount_mist, status, created_at)
     VALUES ('0xold', 'old', $1, 'sent', now() - interval '2 days'),
            ('0xfailed', 'failed', $1, 'failed', now())`,
    [(BigInt(50) * MIST_PER_SUI).toString()],
  );
  const firstAddress = suiAddress();
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const first = enforceDrip({
    address: firstAddress,
    ip: '203.0.113.60',
    amount,
    limits,
    send: async () => {
      await gate;
      return { ok: false, error: 'The drip did not land.' };
    },
  });
  let sawPending = false;
  for (let i = 0; i < 50; i += 1) {
    const pending = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM faucet_requests WHERE address = $1 AND status = 'pending'`,
      [firstAddress],
    );
    if (Number(pending.rows[0]?.n) === 1) {
      sawPending = true;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(sawPending, true);
  const capped = await enforceDrip({
    address: suiAddress(),
    ip: '203.0.113.61',
    amount,
    limits,
    send: okSend('over-cap'),
  });
  assert.equal(capped.status, 429);
  if (capped.status === 429) assert.equal(capped.error, MSG_DAILY_CAP);
  release();
  const failed = await first;
  assert.equal(failed.status, 502);
  const afterFailure = await enforceDrip({
    address: suiAddress(),
    ip: '203.0.113.62',
    amount,
    limits,
    send: okSend('cap-free'),
  });
  assert.equal(afterFailure.status, 200);
  const over = await enforceDrip({
    address: suiAddress(),
    ip: '203.0.113.63',
    amount,
    limits,
    send: okSend('cap-over'),
  });
  assert.equal(over.status, 429);
  if (over.status === 429) assert.equal(over.error, MSG_DAILY_CAP);
});

serial('a failed send removes the claim so the address can retry', async () => {
  await resetStore();
  const pool = getPool();
  assert.ok(pool);
  const recipient = suiAddress();
  const failed = await enforceDrip({
    address: recipient,
    ip: '203.0.113.70',
    amount,
    limits: openLimits,
    send: async () => ({ ok: false, error: 'The drip did not land.' }),
  });
  assert.equal(failed.status, 502);
  const claims = await pool.query('SELECT address FROM faucet_claims WHERE address = $1', [recipient]);
  assert.equal(claims.rowCount, 0);
  const audit = await pool.query<{ status: string; error: string }>(
    'SELECT status, error FROM faucet_requests WHERE address = $1',
    [recipient],
  );
  assert.equal(audit.rows[0]?.status, 'failed');
  assert.match(audit.rows[0]?.error ?? '', /did not land/);

  const thrown = await enforceDrip({
    address: recipient,
    ip: '203.0.113.71',
    amount,
    limits: openLimits,
    send: async () => {
      throw new Error('rpc down');
    },
  });
  assert.equal(thrown.status, 502);
  const retried = await enforceDrip({
    address: recipient,
    ip: '203.0.113.72',
    amount,
    limits: openLimits,
    send: okSend('recovered'),
  });
  assert.equal(retried.status, 200);
  const finalClaim = await pool.query<{ pending: boolean; digest: string }>(
    'SELECT pending, digest FROM faucet_claims WHERE address = $1',
    [recipient],
  );
  assert.equal(finalClaim.rows[0]?.pending, false);
  assert.equal(finalClaim.rows[0]?.digest, 'recovered');
});

serial('an unreachable database fails closed', async () => {
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgres://faucet:faucet@127.0.0.1:1/faucet';
  await closePool();
  try {
    const result = await enforceDrip({
      address: suiAddress(),
      ip: '203.0.113.80',
      amount,
      limits: openLimits,
      lock: false,
      send: okSend('should-not'),
    });
    assert.equal(result.status, 503);
    if (result.status === 503) assert.equal(result.error, MSG_STORE);
    process.env.DATABASE_URL = previous;
    await closePool();
    const gate = await readClaimGate(suiAddress());
    assert.equal(gate.state, 'clear');
  } finally {
    process.env.DATABASE_URL = previous;
    await closePool();
  }
});
