// SPDX-License-Identifier: GPL-3.0-only

import { randomBytes } from 'node:crypto';
import Redis from 'ioredis';
import { HOUR_MS, PENDING_MS } from './faucet';
import { normalizePem } from './pem';

export const LOCK_TTL_MS = PENDING_MS;
export const LOCK_KEY_PREFIX = 'yp:faucet:lock:';
export const IP_KEY_PREFIX = 'yp:faucet:ip:';

const RELEASE_LOCK = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";
const TAKE_IP_SLOT = `local n = redis.call('incr', KEYS[1])
if redis.call('pttl', KEYS[1]) < 0 then
  redis.call('pexpire', KEYS[1], ARGV[1])
end
return n`;

interface ValkeyCache {
  signature: string;
  client: Redis;
}

const globalForValkey = globalThis as typeof globalThis & { __ypValkey?: ValkeyCache };

export function valkeyUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const url = env.VALKEY_URL?.trim() || env.REDIS_URL?.trim();
  return url || undefined;
}

export function lockKey(address: string): string {
  return `${LOCK_KEY_PREFIX}${address}`;
}

export function ipKey(ipHash: string): string {
  return `${IP_KEY_PREFIX}${ipHash}`;
}

function valkeyCa(url: string, env: NodeJS.ProcessEnv): string | undefined {
  if (!url.startsWith('rediss://')) return undefined;
  return normalizePem(env.VALKEY_CA_CERT) ?? normalizePem(env.PG_CA_CERT);
}

export function getValkey(env: NodeJS.ProcessEnv = process.env): Redis | null {
  const url = valkeyUrl(env);
  if (!url) return null;
  const ca = valkeyCa(url, env);
  const signature = `${url}\0${ca ?? ''}`;
  const cached = globalForValkey.__ypValkey;
  if (cached?.signature === signature) return cached.client;
  if (cached) cached.client.disconnect();
  const client = new Redis(url, {
    connectTimeout: 1000,
    commandTimeout: 1000,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    connectionName: 'yp-faucet',
    retryStrategy(times: number) {
      return Math.min(50 * times, 2000);
    },
    ...(ca ? { tls: { ca } } : {}),
  });
  client.on('error', () => {
    // A blip fails the current command. Postgres still enforces the address and daily caps.
  });
  globalForValkey.__ypValkey = { signature, client };
  return client;
}

export function closeValkey(): void {
  const cached = globalForValkey.__ypValkey;
  globalForValkey.__ypValkey = undefined;
  if (!cached) return;
  cached.client.disconnect();
}

export type LockResult =
  | { state: 'acquired'; token: string }
  | { state: 'busy' }
  | { state: 'unavailable' };

export async function acquireAddressLock(address: string): Promise<LockResult> {
  const client = getValkey();
  if (!client) return { state: 'unavailable' };
  const token = randomBytes(16).toString('hex');
  try {
    const result = await client.set(lockKey(address), token, 'PX', LOCK_TTL_MS, 'NX');
    if (result === 'OK') return { state: 'acquired', token };
    return { state: 'busy' };
  } catch {
    return { state: 'unavailable' };
  }
}

export async function releaseAddressLock(address: string, token: string): Promise<void> {
  const client = getValkey();
  if (!client) return;
  try {
    await client.eval(RELEASE_LOCK, 1, lockKey(address), token);
  } catch {
    // The key expires on its own after LOCK_TTL_MS.
  }
}

export async function takeIpSlot(ipHash: string, limit: number): Promise<'ok' | 'limited' | 'unavailable'> {
  const client = getValkey();
  if (!client) return 'unavailable';
  try {
    const count = Number(await client.eval(TAKE_IP_SLOT, 1, ipKey(ipHash), String(HOUR_MS)));
    if (!Number.isFinite(count)) return 'unavailable';
    return count > limit ? 'limited' : 'ok';
  } catch {
    return 'unavailable';
  }
}
