// SPDX-License-Identifier: GPL-3.0-only

import { createHash } from 'node:crypto';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const PENDING_MS = 2 * 60 * 1000;
export const HOUR_MS = 60 * 60 * 1000;
export const MIST_PER_SUI = BigInt('1000000000');
const MIST_PER_HUNDREDTH = MIST_PER_SUI / BigInt(100);
export const DEFAULT_FAUCET_MIST = BigInt(2) * MIST_PER_SUI;
/** The paying wallet must hold at least this much before a drip is offered. */
export const MIN_FAUCET_RESERVE_MIST = BigInt(5) * MIST_PER_SUI;
export const DEFAULT_DAILY_CAP_SUI = 100;
export const DEFAULT_IP_LIMIT_PER_HOUR = 3;
/** Used when FAUCET_IP_HASH_SALT is empty so a missing salt still never stores a raw IP. */
export const DEFAULT_IP_HASH_SALT = 'yp-faucet-unset-salt';

export const MSG_COOLDOWN = 'This address already received testnet SUI in the last 24 hours.';
export const MSG_INFLIGHT = 'A drip for this address is already in progress.';
export const MSG_IP_LIMIT = 'Too many drip requests from this network. Try again in about an hour.';
export const MSG_DAILY_CAP = 'The faucet has reached its daily limit. Try again later.';
export const MSG_STORE = 'The faucet store is unavailable.';

export function faucetReserveOk(balance: bigint, minimum: bigint = MIN_FAUCET_RESERVE_MIST): boolean {
  return balance >= minimum;
}

export function lowReserveMessage(minimum: bigint = MIN_FAUCET_RESERVE_MIST): string {
  return `The faucet wallet needs at least ${formatMist(minimum)} SUI before it can send a drip.`;
}

export interface FaucetClaim {
  address: string;
  at: number;
  digest?: string;
  pending?: boolean;
  token?: string;
}

export function claimDecision(
  claim: FaucetClaim | undefined,
  now: number,
): { ok: true } | { ok: false; nextAt: number; inflight?: boolean } {
  if (!claim) return { ok: true };
  if (claim.pending && !claim.digest) {
    if (now - claim.at > PENDING_MS) return { ok: true };
    return { ok: false, inflight: true, nextAt: claim.at + PENDING_MS };
  }
  const nextAt = claim.at + DAY_MS;
  if (now >= nextAt) return { ok: true };
  return { ok: false, nextAt };
}

export function formatMist(mist: string | bigint): string {
  const value = typeof mist === 'bigint' ? mist : BigInt(mist);
  const negative = value < BigInt(0);
  const abs = negative ? value * BigInt(-1) : value;
  const whole = abs / MIST_PER_SUI;
  const fraction = (abs % MIST_PER_SUI).toString().padStart(9, '0').replace(/0+$/, '');
  const text = fraction ? `${whole}.${fraction}` : `${whole}`;
  return negative ? `-${text}` : text;
}

/**
 * SUI amount for the collapsed wallet pill, rounded half up to 2 decimal places.
 * Exact zero is "0". A non-zero amount that would show as 0.00 is "<0.01"
 * (or ">-0.01" when negative) so dust is not presented as an empty balance.
 */
export function formatMistCompact(mist: string | bigint): string {
  const value = typeof mist === 'bigint' ? mist : BigInt(mist);
  const negative = value < BigInt(0);
  const abs = negative ? value * BigInt(-1) : value;
  if (abs === BigInt(0)) return '0';
  const hundredths = (abs + MIST_PER_HUNDREDTH / BigInt(2)) / MIST_PER_HUNDREDTH;
  if (hundredths === BigInt(0)) return negative ? '>-0.01' : '<0.01';
  const whole = hundredths / BigInt(100);
  const fraction = (hundredths % BigInt(100)).toString().padStart(2, '0');
  const text = `${whole}.${fraction}`;
  return negative ? `-${text}` : text;
}

export function formatWait(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  if (minutes > 0) return `${minutes}m`;
  return `${total}s`;
}

function parsePositiveInteger(raw: string | undefined, fallback: bigint, name: string): bigint {
  const trimmed = raw?.trim();
  if (!trimmed) return fallback;
  if (!/^\d+$/.test(trimmed) || trimmed === '0') {
    throw new Error(`${name} must be a positive integer.`);
  }
  return BigInt(trimmed);
}

export function parseFaucetAmount(raw: string | undefined): bigint {
  return parsePositiveInteger(raw, DEFAULT_FAUCET_MIST, 'FAUCET_AMOUNT_MIST');
}

export function parseMinReserve(raw: string | undefined): bigint {
  return parsePositiveInteger(raw, MIN_FAUCET_RESERVE_MIST, 'FAUCET_MIN_RESERVE_MIST');
}

export function parseDailyCapMist(raw: string | undefined): bigint {
  const trimmed = raw?.trim();
  if (!trimmed) return BigInt(DEFAULT_DAILY_CAP_SUI) * MIST_PER_SUI;
  if (!/^\d+$/.test(trimmed)) {
    throw new Error('FAUCET_DAILY_CAP_SUI must be a non-negative integer.');
  }
  return BigInt(trimmed) * MIST_PER_SUI;
}

export function parseIpLimit(raw: string | undefined): number {
  const trimmed = raw?.trim();
  if (!trimmed) return DEFAULT_IP_LIMIT_PER_HOUR;
  if (!/^\d+$/.test(trimmed) || trimmed === '0') {
    throw new Error('FAUCET_IP_LIMIT_PER_HOUR must be a positive integer.');
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value)) {
    throw new Error('FAUCET_IP_LIMIT_PER_HOUR must be a positive integer.');
  }
  return value;
}

export interface FaucetLimits {
  dailyCapMist: bigint;
  ipLimit: number;
  ipSalt: string;
}

export function faucetLimitsFromEnv(env: NodeJS.ProcessEnv = process.env): {
  amount: bigint;
  minimum: bigint;
  limits: FaucetLimits;
} {
  return {
    amount: parseFaucetAmount(env.FAUCET_AMOUNT_MIST),
    minimum: parseMinReserve(env.FAUCET_MIN_RESERVE_MIST),
    limits: {
      dailyCapMist: parseDailyCapMist(env.FAUCET_DAILY_CAP_SUI),
      ipLimit: parseIpLimit(env.FAUCET_IP_LIMIT_PER_HOUR),
      ipSalt: ipHashSalt(env.FAUCET_IP_HASH_SALT),
    },
  };
}

export function ipHashSalt(raw: string | undefined): string {
  const trimmed = raw?.trim();
  return trimmed ? trimmed : DEFAULT_IP_HASH_SALT;
}

export function clientIp(headers: { get(name: string): string | null }): string {
  const forwarded = headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const real = headers.get('x-real-ip')?.trim();
  return real || 'unknown';
}

export function hashClientIp(ip: string, salt: string): string {
  return createHash('sha256').update(`${salt}\0${ip}`).digest('hex');
}
