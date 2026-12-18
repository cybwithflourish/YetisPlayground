// SPDX-License-Identifier: GPL-3.0-only

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type pg from 'pg';

const MIGRATION_LOCK = '872341002';

export async function applyMigrations(
  pool: pg.Pool,
  directory: string,
): Promise<{ applied: string[]; skipped: string[] }> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  const files = readdirSync(directory)
    .filter((name) => name.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b, 'en'));
  const applied: string[] = [];
  const skipped: string[] = [];
  for (const file of files) {
    const sql = readFileSync(path.join(directory, file), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1::bigint)', [MIGRATION_LOCK]);
      const found = await client.query('SELECT 1 FROM schema_migrations WHERE id = $1', [file]);
      if ((found.rowCount ?? 0) > 0) {
        await client.query('COMMIT');
        skipped.push(file);
        continue;
      }
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [file]);
      await client.query('COMMIT');
      applied.push(file);
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // The connection may already be aborted.
      }
      throw error;
    } finally {
      client.release();
    }
  }
  return { applied, skipped };
}
