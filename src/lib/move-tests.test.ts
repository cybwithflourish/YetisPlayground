// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findMoveTests, localTestCommand } from './move-tests';

describe('move tests', () => {
  it('lists #[test] functions and ignores ordinary ones', () => {
    const tests = findMoveTests({
      'sources/hello.move': `module hello::hello {
    public fun say(): u64 { 1 }

    #[test]
    fun say_is_one() {
        assert!(say() == 1, 0);
    }

    // #[test]
    fun commented() {}
}`,
      'Move.toml': 'name = "hello"',
    });
    assert.deepEqual(tests.map((item) => item.name), ['say_is_one']);
    assert.equal(tests[0]?.module, 'hello::hello');
    assert.equal(tests[0]?.line, 5);
    assert.equal(localTestCommand(), 'sui move test');
  });
});
