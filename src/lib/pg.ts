// SPDX-License-Identifier: GPL-3.0-only

import pg from 'pg';
import { normalizePem } from './pem';

const POOL_MAX = 3;

interface PgCache {
  signature: string;
  pool: pg.Pool;
}

const globalForPg = globalThis as typeof globalThis & { __ypPg?: PgCache };

export function databaseUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const url = env.DATABASE_URL?.trim();
  return url || undefined;
}

export function sslModeOf(connectionString: string): string | undefined {
  const queryAt = connectionString.indexOf('?');
  if (queryAt === -1) return undefined;
  for (const part of connectionString.slice(queryAt + 1).split('&')) {
    const [key, value = ''] = part.split('=');
    if (key.toLowerCase() === 'sslmode') return decodeURIComponent(value).toLowerCase();
  }
  return undefined;
}

/** Drop sslmode so node-pg cannot replace an explicit `ssl` option. pg 8 treats `require` as verify-full. */
export function withoutSslMode(connectionString: string): string {
  const queryAt = connectionString.indexOf('?');
  if (queryAt === -1) return connectionString;
  const params = connectionString.slice(queryAt + 1).split('&').filter((part) => {
    const key = part.split('=')[0] ?? '';
    return key.toLowerCase() !== 'sslmode';
  });
  const base = connectionString.slice(0, queryAt);
  return params.length ? `${base}?${params.join('&')}` : base;
}

export function postgresSsl(connectionString: string, caPem: string | undefined): pg.PoolConfig['ssl'] {
  const mode = sslModeOf(connectionString);
  const ca = normalizePem(caPem);
  if (mode === 'disable') return false;
  if (ca) return { rejectUnauthorized: true, ca };
  // Aiven URLs use sslmode=require. That mode encrypts without verifying a private CA.
  if (mode === 'require' || mode === 'prefer' || mode === 'allow' || mode === 'no-verify') {
    return { rejectUnauthorized: false };
  }
  if (mode === 'verify-ca' || mode === 'verify-full') return { rejectUnauthorized: true };
  return undefined;
}

export function postgresPoolConfig(connectionString: string, caPem: string | undefined): pg.PoolConfig {
  const ssl = postgresSsl(connectionString, caPem);
  const managed = ssl !== undefined;
  return {
    connectionString: managed ? withoutSslMode(connectionString) : connectionString,
    ssl,
    max: POOL_MAX,
    connectionTimeoutMillis: 2500,
    idleTimeoutMillis: 10_000,
    application_name: 'yp-faucet',
  };
}

export function getPool(env: NodeJS.ProcessEnv = process.env): pg.Pool | null {
  const url = databaseUrl(env);
  if (!url) return null;
  const caPem = env.PG_CA_CERT;
  const signature = `${url}\0${caPem ?? ''}`;
  const cached = globalForPg.__ypPg;
  if (cached?.signature === signature) return cached.pool;
  if (cached) void cached.pool.end().catch(() => undefined);
  const pool = new pg.Pool(postgresPoolConfig(url, caPem));
  pool.on('error', () => {
    // An idle client can error after the server restarts. The next query opens a new one.
  });
  globalForPg.__ypPg = { signature, pool };
  return pool;
}

export async function closePool(): Promise<void> {
  const cached = globalForPg.__ypPg;
  globalForPg.__ypPg = undefined;
  if (!cached) return;
  await cached.pool.end();
}
