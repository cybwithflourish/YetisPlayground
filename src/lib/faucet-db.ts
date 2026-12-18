// SPDX-License-Identifier: GPL-3.0-only

import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import { claimDecision, MSG_COOLDOWN, MSG_DAILY_CAP, MSG_INFLIGHT, MSG_IP_LIMIT, PENDING_MS, type FaucetLimits } from './faucet';

const RESERVE_LOCK = '872341001';

/**
 * One statement decides the 24 hour cooldown and a stale in-flight drip.
 * A lost race updates nothing and returns no row.
 */
export const CLAIM_SQL = `
INSERT INTO faucet_claims (address, claimed_at, pending, digest, amount_mist, claim_token)
VALUES ($1, now(), true, NULL, $2::bigint, $3)
ON CONFLICT (address) DO UPDATE
SET claimed_at = now(),
    pending = true,
    digest = NULL,
    amount_mist = EXCLUDED.amount_mist,
    claim_token = EXCLUDED.claim_token
WHERE faucet_claims.claimed_at <= now() - interval '24 hours'
   OR (
     faucet_claims.pending = true
     AND faucet_claims.digest IS NULL
     AND faucet_claims.claimed_at < now() - interval '2 minutes'
   )
RETURNING *
`;

const DAILY_USED_SQL = `
SELECT COALESCE(SUM(amount_mist), 0)::bigint AS used
FROM faucet_requests
WHERE created_at > now() - interval '24 hours'
  AND (
    status = 'sent'
    OR (status = 'pending' AND created_at > now() - interval '2 minutes')
  )
`;

const IP_COUNT_SQL = `
SELECT count(*)::int AS n
FROM faucet_requests
WHERE ip_hash = $1
  AND created_at > now() - interval '1 hour'
`;

export interface ClaimHold {
  address: string;
  token: string;
  requestId: string;
}

export type ReserveResult =
  | { ok: true; hold: ClaimHold }
  | { ok: false; status: 409 | 429; error: string; nextAt?: number };

interface ClaimView {
  address: string;
  claimed_at: Date | string;
  pending: boolean;
  digest: string | null;
  db_now: Date | string;
}

function millis(value: Date | string): number {
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

function blocked(row: ClaimView): ReserveResult {
  const at = millis(row.claimed_at);
  const now = millis(row.db_now);
  const decision = claimDecision({
    address: row.address,
    at,
    pending: row.pending && !row.digest,
    digest: row.digest ?? undefined,
  }, now);
  if (!decision.ok && decision.inflight) {
    return { ok: false, status: 409, error: MSG_INFLIGHT, nextAt: decision.nextAt };
  }
  if (!decision.ok) {
    return { ok: false, status: 429, error: MSG_COOLDOWN, nextAt: decision.nextAt };
  }
  return { ok: false, status: 409, error: MSG_INFLIGHT, nextAt: now + PENDING_MS };
}

async function rollback(client: pg.PoolClient): Promise<void> {
  try {
    await client.query('ROLLBACK');
  } catch {
    // The transaction may already be closed.
  }
}

export async function reserveClaim(
  client: pg.PoolClient,
  input: { address: string; amount: bigint; ipHash: string; limits: FaucetLimits; checkIp: boolean },
): Promise<ReserveResult> {
  await client.query('BEGIN');
  try {
    await client.query('SELECT pg_advisory_xact_lock($1::bigint)', [RESERVE_LOCK]);
    if (input.checkIp) {
      const count = await client.query<{ n: number }>(IP_COUNT_SQL, [input.ipHash]);
      if (Number(count.rows[0]?.n ?? 0) >= input.limits.ipLimit) {
        await client.query('ROLLBACK');
        return { ok: false, status: 429, error: MSG_IP_LIMIT };
      }
    }
    const used = await client.query<{ used: string }>(DAILY_USED_SQL);
    if (BigInt(used.rows[0]?.used ?? '0') + input.amount > input.limits.dailyCapMist) {
      await client.query('ROLLBACK');
      return { ok: false, status: 429, error: MSG_DAILY_CAP };
    }
    const token = randomBytes(16).toString('hex');
    const claimed = await client.query(CLAIM_SQL, [input.address, input.amount.toString(), token]);
    if ((claimed.rowCount ?? 0) === 0) {
      const existing = await client.query<ClaimView>(
        `SELECT address, claimed_at, pending, digest, now() AS db_now
         FROM faucet_claims WHERE address = $1`,
        [input.address],
      );
      await client.query('ROLLBACK');
      const row = existing.rows[0];
      if (!row) return { ok: false, status: 409, error: MSG_INFLIGHT, nextAt: Date.now() + PENDING_MS };
      return blocked(row);
    }
    const audit = await client.query<{ id: string }>(
      `INSERT INTO faucet_requests (address, ip_hash, amount_mist, status)
       VALUES ($1, $2, $3::bigint, 'pending')
       RETURNING id`,
      [input.address, input.ipHash, input.amount.toString()],
    );
    const requestId = String(audit.rows[0]?.id ?? '');
    await client.query('COMMIT');
    return { ok: true, hold: { address: input.address, token, requestId } };
  } catch (error) {
    await rollback(client);
    throw error;
  }
}

function clip(error: string): string {
  return error.length > 500 ? error.slice(0, 500) : error;
}

export async function completeClaim(pool: pg.Pool, hold: ClaimHold, digest: string): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE faucet_claims
       SET pending = false, digest = $2, claimed_at = now(), claim_token = NULL
       WHERE address = $1 AND claim_token = $3`,
      [hold.address, digest, hold.token],
    );
    await client.query(
      `UPDATE faucet_requests
       SET status = 'sent', digest = $2
       WHERE id = $1::bigint AND status = 'pending'`,
      [hold.requestId, digest],
    );
    await client.query('COMMIT');
  } catch (error) {
    await rollback(client);
    throw error;
  } finally {
    client.release();
  }
}

export async function failClaim(pool: pg.Pool, hold: ClaimHold, error: string, digest?: string): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `DELETE FROM faucet_claims
       WHERE address = $1 AND claim_token = $2 AND pending = true`,
      [hold.address, hold.token],
    );
    await client.query(
      `UPDATE faucet_requests
       SET status = 'failed', error = $2, digest = $3
       WHERE id = $1::bigint AND status = 'pending'`,
      [hold.requestId, clip(error), digest ?? null],
    );
    await client.query('COMMIT');
  } catch (error) {
    await rollback(client);
    throw error;
  } finally {
    client.release();
  }
}

export async function readPostgresClaim(
  pool: pg.Pool,
  address: string,
): Promise<{ state: 'clear' } | { state: 'wait'; nextAt: number; inflight: boolean }> {
  const result = await pool.query<ClaimView>(
    `SELECT address, claimed_at, pending, digest, now() AS db_now
     FROM faucet_claims WHERE address = $1`,
    [address],
  );
  const row = result.rows[0];
  if (!row) return { state: 'clear' };
  const decision = claimDecision({
    address: row.address,
    at: millis(row.claimed_at),
    pending: row.pending && !row.digest,
    digest: row.digest ?? undefined,
  }, millis(row.db_now));
  if (decision.ok) return { state: 'clear' };
  return { state: 'wait', nextAt: decision.nextAt, inflight: Boolean(decision.inflight) };
}
