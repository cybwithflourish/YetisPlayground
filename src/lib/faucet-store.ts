// SPDX-License-Identifier: GPL-3.0-only

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { FaucetClaim } from './faucet';

export type FaucetTable = Record<string, FaucetClaim>;

const filePath = path.join(process.cwd(), '.data', 'faucet-claims.json');
let chain: Promise<unknown> = Promise.resolve();

function readTable(): FaucetTable {
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as FaucetTable;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeTable(table: FaucetTable) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(table));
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
