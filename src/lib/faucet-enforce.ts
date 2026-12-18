// SPDX-License-Identifier: GPL-3.0-only

import { randomBytes } from 'node:crypto';
import {
  claimDecision,
  hashClientIp,
  MSG_COOLDOWN,
  MSG_INFLIGHT,
  MSG_IP_LIMIT,
  MSG_STORE,
  PENDING_MS,
  type FaucetLimits,
} from './faucet';
import { completeClaim, failClaim, readPostgresClaim, reserveClaim } from './faucet-db';
import { updateClaims } from './faucet-store';
import { databaseUrl, getPool } from './pg';
import { acquireAddressLock, releaseAddressLock, takeIpSlot } from './valkey';

export type FaucetSendResult = { ok: true; digest: string } | { ok: false; error: string };

export type DripResult =
  | { status: 200; digest: string; amountMist: string }
  | { status: 409; error: string; nextAt: number }
  | { status: 429; error: string; nextAt?: number }
  | { status: 502; error: string }
  | { status: 503; error: string };

export type ClaimGate =
  | { state: 'clear' }
  | { state: 'wait'; nextAt: number; inflight: boolean }
  | { state: 'down' };

function blocked(decision: { ok: false; nextAt: number; inflight?: boolean }): DripResult {
  if (decision.inflight) return { status: 409, error: MSG_INFLIGHT, nextAt: decision.nextAt };
  return { status: 429, error: MSG_COOLDOWN, nextAt: decision.nextAt };
}

function sendError(error: unknown): string {
  return error instanceof Error ? error.message : 'The drip could not be sent.';
}

async function dripFromFile(address: string, amount: bigint, send: () => Promise<FaucetSendResult>): Promise<DripResult> {
  return updateClaims(async (table, commit) => {
    const now = Date.now();
    const decision = claimDecision(table[address], now);
    if (!decision.ok) return blocked(decision);
    const token = randomBytes(16).toString('hex');
    table[address] = { address, at: now, pending: true, token };
    commit();
    try {
      const sent = await send();
      if (!sent.ok) {
        if (table[address]?.token === token) delete table[address];
        commit();
        return { status: 502, error: sent.error };
      }
      table[address] = { address, at: Date.now(), digest: sent.digest };
      return { status: 200, digest: sent.digest, amountMist: amount.toString() };
    } catch (error) {
      if (table[address]?.token === token) delete table[address];
      commit();
      return { status: 502, error: sendError(error) };
    }
  });
}

async function dripFromPostgres(input: {
  address: string;
  amount: bigint;
  ipHash: string;
  limits: FaucetLimits;
  checkIp: boolean;
  send: () => Promise<FaucetSendResult>;
}): Promise<DripResult> {
  const pool = getPool();
  if (!pool) return { status: 503, error: MSG_STORE };
  const client = await pool.connect();
  let reserved: Awaited<ReturnType<typeof reserveClaim>>;
  try {
    reserved = await reserveClaim(client, input);
  } finally {
    client.release();
  }
  if (!reserved.ok) {
    if (reserved.status === 409) {
      return { status: 409, error: reserved.error, nextAt: reserved.nextAt ?? Date.now() + PENDING_MS };
    }
    return { status: reserved.status, error: reserved.error, nextAt: reserved.nextAt };
  }
  const hold = reserved.hold;
  try {
    const sent = await input.send();
    if (!sent.ok) {
      try {
        await failClaim(pool, hold, sent.error);
      } catch {
        // The pending row expires after two minutes and the address can retry.
      }
      return { status: 502, error: sent.error };
    }
    try {
      await completeClaim(pool, hold, sent.digest);
    } catch {
      // The coins moved. A failed bookkeeping write must not hide the digest.
    }
    return { status: 200, digest: sent.digest, amountMist: input.amount.toString() };
  } catch (error) {
    const message = sendError(error);
    try {
      await failClaim(pool, hold, message);
    } catch {
      // Same stale-pending recovery as a normal send failure.
    }
    return { status: 502, error: message };
  }
}

export async function enforceDrip(input: {
  address: string;
  ip: string;
  amount: bigint;
  limits: FaucetLimits;
  send: () => Promise<FaucetSendResult>;
  lock?: boolean;
}): Promise<DripResult> {
  const useDatabase = Boolean(databaseUrl());
  if (useDatabase && !getPool()) return { status: 503, error: MSG_STORE };

  const lock = input.lock === false ? { state: 'unavailable' as const } : await acquireAddressLock(input.address);
  if (lock.state === 'busy') {
    return { status: 409, error: MSG_INFLIGHT, nextAt: Date.now() + PENDING_MS };
  }

  try {
    const ipHash = hashClientIp(input.ip || 'unknown', input.limits.ipSalt);
    const slot = await takeIpSlot(ipHash, input.limits.ipLimit);
    if (slot === 'limited') return { status: 429, error: MSG_IP_LIMIT };
    if (!useDatabase) return await dripFromFile(input.address, input.amount, input.send);
    try {
      return await dripFromPostgres({
        address: input.address,
        amount: input.amount,
        ipHash,
        limits: input.limits,
        checkIp: slot === 'unavailable',
        send: input.send,
      });
    } catch {
      return { status: 503, error: MSG_STORE };
    }
  } finally {
    if (lock.state === 'acquired') await releaseAddressLock(input.address, lock.token);
  }
}

export async function readClaimGate(address: string): Promise<ClaimGate> {
  if (!databaseUrl()) {
    try {
      return await updateClaims(async (table) => {
        const decision = claimDecision(table[address], Date.now());
        if (decision.ok) return { state: 'clear' };
        return { state: 'wait', nextAt: decision.nextAt, inflight: Boolean(decision.inflight) };
      });
    } catch {
      return { state: 'clear' };
    }
  }
  const pool = getPool();
  if (!pool) return { state: 'down' };
  try {
    return await readPostgresClaim(pool, address);
  } catch {
    return { state: 'down' };
  }
}
