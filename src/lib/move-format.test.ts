// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatMove } from './move-format';

describe('formatMove', () => {
  it('indents braces and leaves strings alone', () => {
    const formatted = formatMove('module hello::hello {\npublic fun say(): vector<u8> {\nb" { not a block"\n}\n}\n');
    assert.equal(formatted, `module hello::hello {
    public fun say(): vector<u8> {
        b" { not a block"
    }
}
`);
  });
});
