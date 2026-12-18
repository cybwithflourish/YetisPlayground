// SPDX-License-Identifier: GPL-3.0-only

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FaucetClaim } from './faucet';

export type FaucetTable = Record<string, FaucetClaim>;

let chain: Promise<unknown> = Promise.resolve();

function storePath(): string {
  // Tests use a separate file. The name stays a static path so the server bundle does not trace the whole repo.
  if (process.env.FAUCET_CLAIM_FILE === 'test') return path.join(process.cwd(), '.data', 'faucet-claims.test.json');
  if (process.env.VERCEL) return path.join(tmpdir(), 'yeti-faucet-claims.json');
  return path.join(process.cwd(), '.data', 'faucet-claims.json');
}

function readTable(): FaucetTable {
  try {
    const parsed = JSON.parse(readFileSync(storePath(), 'utf8')) as FaucetTable;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeTable(table: FaucetTable) {
  const target = storePath();
  const fallback = path.join(tmpdir(), 'yeti-faucet-claims.json');
  for (const file of target === fallback ? [target] : [target, fallback]) {
    try {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(table));
      return;
    } catch {
      if (file === fallback) throw new Error('The faucet claim list could not be saved.');
    }
  }
}

export function updateClaims<T>(mutate: (table: FaucetTable, commit: () => void) => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const table = readTable();
    const result = await mutate(table, () => writeTable(table));
    writeTable(table);
    return result;
  });
  chain = run.then(() => undefined, () => undefined);
  return run;
}
