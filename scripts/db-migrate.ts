// SPDX-License-Identifier: GPL-3.0-only

import path from 'node:path';
import { applyMigrations } from '../src/lib/db-migrate';
import { closePool, databaseUrl, getPool } from '../src/lib/pg';

async function main(): Promise<void> {
  const ifConfigured = process.argv.includes('--if-configured');
  if (!databaseUrl()) {
    if (ifConfigured) {
      console.log('DATABASE_URL is not set. Skipping migrations.');
      return;
    }
    console.error('DATABASE_URL is not set. Set it before running migrations, or pass --if-configured to skip.');
    process.exitCode = 1;
    return;
  }
  const pool = getPool();
  if (!pool) {
    console.error('DATABASE_URL is not set. Set it before running migrations, or pass --if-configured to skip.');
    process.exitCode = 1;
    return;
  }
  const directory = path.join(process.cwd(), 'db/migrations');
  const result = await applyMigrations(pool, directory);
  for (const id of result.applied) console.log(`applied ${id}`);
  for (const id of result.skipped) console.log(`skip ${id}`);
}

main()
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Migration failed.';
    console.error(message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
