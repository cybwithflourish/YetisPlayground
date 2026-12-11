// SPDX-License-Identifier: GPL-3.0-only

export const DAY_MS = 24 * 60 * 60 * 1000;
export const PENDING_MS = 2 * 60 * 1000;
const MIST_PER_SUI = BigInt('1000000000');
export const DEFAULT_FAUCET_MIST = MIST_PER_SUI;
/** The paying wallet must hold at least this much before a drip is offered. */
export const MIN_FAUCET_RESERVE_MIST = BigInt(3) * MIST_PER_SUI;

export function faucetReserveOk(balance: bigint): boolean {
  return balance >= MIN_FAUCET_RESERVE_MIST;
}

export interface FaucetClaim {
  address: string;
  at: number;
  digest?: string;
  pending?: boolean;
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

export function formatWait(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  if (minutes > 0) return `${minutes}m`;
  return `${total}s`;
}

export function parseFaucetAmount(raw: string | undefined): bigint {
  const trimmed = raw?.trim();
  if (!trimmed) return DEFAULT_FAUCET_MIST;
  if (!/^\d+$/.test(trimmed) || trimmed === '0') {
    throw new Error('FAUCET_AMOUNT_MIST must be a positive integer.');
  }
  return BigInt(trimmed);
}
