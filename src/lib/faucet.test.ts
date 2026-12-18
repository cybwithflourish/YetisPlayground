// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { CLAIM_SQL } from './faucet-db';
import {
  DAY_MS,
  DEFAULT_FAUCET_MIST,
  DEFAULT_IP_HASH_SALT,
  MIN_FAUCET_RESERVE_MIST,
  MIST_PER_SUI,
  MSG_DAILY_CAP,
  PENDING_MS,
  claimDecision,
  clientIp,
  faucetReserveOk,
  formatMist,
  formatMistCompact,
  formatWait,
  hashClientIp,
  ipHashSalt,
  lowReserveMessage,
  parseDailyCapMist,
  parseFaucetAmount,
  parseIpLimit,
  parseMinReserve,
} from './faucet';
import { normalizePem } from './pem';
import { postgresPoolConfig, postgresSsl, sslModeOf, withoutSslMode } from './pg';
import { LOCK_TTL_MS, ipKey, lockKey, valkeyUrl } from './valkey';

const PEM = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n';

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
    assert.equal(formatMist(DEFAULT_FAUCET_MIST), '2');
    assert.equal(formatWait(3_600_000 + 120_000), '1h 2m');
    assert.equal(formatWait(24 * 60 * 60 * 1000), '24h');
  });

  it('defaults the drip to 2 SUI and still accepts an override', () => {
    assert.equal(parseFaucetAmount(undefined), BigInt('2000000000'));
    assert.equal(parseFaucetAmount('1000000000'), MIST_PER_SUI);
    assert.throws(() => parseFaucetAmount('0'), /positive integer/);
  });

  it('requires the faucet wallet to hold at least 5 SUI', () => {
    assert.equal(MIN_FAUCET_RESERVE_MIST, BigInt('5000000000'));
    assert.equal(parseMinReserve(undefined), MIN_FAUCET_RESERVE_MIST);
    assert.equal(parseMinReserve('5000000000'), MIN_FAUCET_RESERVE_MIST);
    assert.equal(faucetReserveOk(MIN_FAUCET_RESERVE_MIST), true);
    assert.equal(faucetReserveOk(MIN_FAUCET_RESERVE_MIST - BigInt(1)), false);
    assert.equal(faucetReserveOk(BigInt(9), BigInt(10)), false);
    assert.equal(lowReserveMessage(), 'The faucet wallet needs at least 5 SUI before it can send a drip.');
  });

  it('reads the daily cap and the hourly IP limit', () => {
    assert.equal(parseDailyCapMist(undefined), BigInt(100) * MIST_PER_SUI);
    assert.equal(parseDailyCapMist('0'), BigInt(0));
    assert.equal(parseDailyCapMist('4'), BigInt(4) * MIST_PER_SUI);
    assert.throws(() => parseDailyCapMist('-1'), /non-negative/);
    assert.equal(parseIpLimit(undefined), 3);
    assert.equal(parseIpLimit('3'), 3);
    assert.throws(() => parseIpLimit('0'), /positive integer/);
    assert.equal(MSG_DAILY_CAP.length > 0, true);
  });
});

describe('client IP hashing', () => {
  it('uses the first forwarded address, then x-real-ip', () => {
    const headers = new Headers({ 'x-forwarded-for': '203.0.113.5, 10.0.0.8', 'x-real-ip': '198.51.100.2' });
    assert.equal(clientIp(headers), '203.0.113.5');
    assert.equal(clientIp(new Headers({ 'x-real-ip': '198.51.100.2' })), '198.51.100.2');
    assert.equal(clientIp(new Headers()), 'unknown');
  });

  it('hashes with the salt and falls back when the salt is empty', () => {
    const hashed = hashClientIp('203.0.113.5', 'salt');
    assert.equal(hashed, hashClientIp('203.0.113.5', 'salt'));
    assert.notEqual(hashed, hashClientIp('203.0.113.5', 'other'));
    assert.notEqual(hashed, '203.0.113.5');
    assert.match(hashed, /^[0-9a-f]{64}$/);
    assert.equal(ipHashSalt('  '), DEFAULT_IP_HASH_SALT);
    assert.equal(ipHashSalt('provided'), 'provided');
  });
});

describe('postgres and valkey connection settings', () => {
  it('normalizes raw, escaped, and base64 PEMs', () => {
    assert.equal(normalizePem(PEM), PEM);
    assert.equal(normalizePem(PEM.trim().replace(/\n/g, '\\n')), PEM);
    assert.equal(normalizePem(`"${PEM.trim().replace(/\n/g, '\\n')}"`), PEM);
    assert.equal(normalizePem(Buffer.from(PEM).toString('base64')), PEM);
    assert.equal(normalizePem('not a certificate'), undefined);
    assert.equal(normalizePem('  '), undefined);
  });

  it('turns Aiven sslmode=require into TLS and verifies when a CA is set', () => {
    const url = 'postgres://faucet:secret@example.aivencloud.com:5432/faucet?sslmode=require';
    assert.equal(sslModeOf(url), 'require');
    assert.deepEqual(postgresSsl(url, undefined), { rejectUnauthorized: false });
    assert.deepEqual(postgresSsl(url, PEM), { rejectUnauthorized: true, ca: PEM });
    const config = postgresPoolConfig(url, PEM);
    assert.equal(config.connectionString?.includes('sslmode'), false);
    assert.equal(config.max, 3);
    assert.deepEqual(postgresSsl('postgres://localhost/faucet?sslmode=disable', PEM), false);
    assert.equal(postgresSsl('postgres://localhost/faucet', undefined), undefined);
    assert.equal(withoutSslMode(`${url}&application_name=yp`), 'postgres://faucet:secret@example.aivencloud.com:5432/faucet?application_name=yp');
  });

  it('keeps the lock key and prefers VALKEY_URL over REDIS_URL', () => {
    assert.equal(LOCK_TTL_MS, 120_000);
    assert.equal(lockKey('0xabc'), 'yp:faucet:lock:0xabc');
    assert.equal(ipKey('deadbeef'), 'yp:faucet:ip:deadbeef');
    const previousValkey = process.env.VALKEY_URL;
    const previousRedis = process.env.REDIS_URL;
    process.env.VALKEY_URL = 'rediss://default:secret@valkey.example:25061';
    process.env.REDIS_URL = 'redis://127.0.0.1:6379';
    try {
      assert.equal(valkeyUrl(), 'rediss://default:secret@valkey.example:25061');
      delete process.env.VALKEY_URL;
      assert.equal(valkeyUrl(), 'redis://127.0.0.1:6379');
      delete process.env.REDIS_URL;
      assert.equal(valkeyUrl(), undefined);
    } finally {
      if (previousValkey === undefined) delete process.env.VALKEY_URL;
      else process.env.VALKEY_URL = previousValkey;
      if (previousRedis === undefined) delete process.env.REDIS_URL;
      else process.env.REDIS_URL = previousRedis;
    }
  });

  it('ships an atomic claim statement and the audit tables', () => {
    assert.match(CLAIM_SQL, /INSERT INTO faucet_claims/);
    assert.match(CLAIM_SQL, /ON CONFLICT \(address\) DO UPDATE/);
    assert.match(CLAIM_SQL, /interval '24 hours'/);
    assert.match(CLAIM_SQL, /interval '2 minutes'/);
    assert.match(CLAIM_SQL, /RETURNING \*/);
    const sql = readFileSync(new URL('../../db/migrations/001_faucet.sql', import.meta.url), 'utf8');
    assert.match(sql, /CREATE TABLE IF NOT EXISTS faucet_claims/);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS faucet_requests/);
    for (const column of ['address', 'ip_hash', 'amount_mist', 'status', 'digest', 'error', 'created_at']) {
      assert.match(sql, new RegExp(column));
    }
  });
});

describe('formatMistCompact', () => {
  it('rounds the wallet pill balance to 2 decimal places', () => {
    assert.equal(formatMist('3952841489'), '3.952841489');
    assert.equal(formatMistCompact('3952841489'), '3.95');
    assert.equal(formatMistCompact(BigInt('3952841489')), '3.95');
  });

  it('shows exact zero as 0 and keeps two decimals otherwise', () => {
    assert.equal(formatMistCompact('0'), '0');
    assert.equal(formatMistCompact(BigInt(0)), '0');
    assert.equal(formatMistCompact('1000000000'), '1.00');
    assert.equal(formatMistCompact('1500000000'), '1.50');
    assert.equal(formatMistCompact('1100000000'), '1.10');
    assert.equal(formatMistCompact('10000000'), '0.01');
  });

  it('rounds half up, including into the next whole SUI', () => {
    assert.equal(formatMistCompact('3954000000'), '3.95');
    assert.equal(formatMistCompact('3955000000'), '3.96');
    assert.equal(formatMistCompact('2995000000'), '3.00');
    assert.equal(formatMistCompact('5000000'), '0.01');
    assert.equal(formatMistCompact('4999999'), '<0.01');
    assert.equal(formatMistCompact('9999999999'), '10.00');
  });

  it('does not present a tiny non-zero balance as zero', () => {
    assert.equal(formatMist('100000'), '0.0001');
    assert.equal(formatMistCompact('100000'), '<0.01');
    assert.equal(formatMistCompact('1'), '<0.01');
  });

  it('keeps a sign and stays exact for balances past the safe integer range', () => {
    assert.equal(formatMistCompact('-1500000000'), '-1.50');
    assert.equal(formatMistCompact('-100000'), '>-0.01');
    assert.equal(formatMistCompact('123456789012345678'), '123456789.01');
  });
});
