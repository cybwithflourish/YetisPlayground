// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildTree } from './FileTree';

describe('buildTree', () => {
  it('nests sources and tests and keeps root files beside the folders', () => {
    const tree = buildTree([
      'sources/errors.move',
      'sources/checkout.move',
      'tests/checkout_tests.move',
      'Move.toml',
      'Move.lock',
      'Published.toml',
    ]);
    assert.deepEqual(tree.map((node) => node.name), ['sources', 'tests', 'Move.lock', 'Move.toml', 'Published.toml']);
    assert.deepEqual(tree[0].children.map((node) => node.name), ['checkout.move', 'errors.move']);
    assert.equal(tree[0].file, false);
    assert.equal(tree[2].file, true);
  });

  it('keeps an empty folder in the tree', () => {
    const tree = buildTree(['Move.toml'], ['notes']);
    assert.deepEqual(tree.map((node) => node.name), ['notes', 'Move.toml']);
    assert.equal(tree[0].file, false);
    assert.deepEqual(tree[0].children, []);
  });
});
