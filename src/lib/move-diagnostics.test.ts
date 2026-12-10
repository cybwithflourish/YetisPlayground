// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseMoveDiagnostics } from './move-diagnostics';

const sample = `error[E03001]: address with no value
   ┌─ sources/treasury.move:13:9
   │
13 │     use sui::coin::{Self, Coin};

warning[W09002]: unused variable
   ┌─ sources/checkout.move:74:13
   │
74 │         let coin = treasury::release<T>(treasury, amount, ctx);
`;

describe('parseMoveDiagnostics', () => {
  it('reads the file and line from a compiler report', () => {
    const diagnostics = parseMoveDiagnostics(sample);
    assert.equal(diagnostics.length, 2);
    assert.deepEqual(diagnostics[0], {
      severity: 'error',
      code: 'E03001',
      message: 'address with no value',
      file: 'sources/treasury.move',
      line: 13,
      column: 9,
    });
    assert.equal(diagnostics[1].severity, 'warning');
    assert.equal(diagnostics[1].file, 'sources/checkout.move');
    assert.equal(diagnostics[1].line, 74);
  });

  it('ignores a successful build report', () => {
    assert.deepEqual(parseMoveDiagnostics('Build successful\nCompiled 5 module(s) for testnet'), []);
  });
});
