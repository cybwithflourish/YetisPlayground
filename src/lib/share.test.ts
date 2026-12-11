// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decodeShare, encodeShare, parseShare, sharePath } from './share';

describe('share links', () => {
  it('round-trips a package through a url-safe token', async () => {
    const token = await encodeShare({
      name: 'Hello',
      files: { 'Move.toml': 'name = "hello"\n', 'sources/hello.move': 'module hello::hello {}' },
      folders: ['sources'],
    });
    assert.equal(token.includes('+'), false);
    assert.equal(token.includes('/'), false);
    assert.equal(sharePath(token).startsWith('/share#'), true);
    const decoded = await decodeShare(token);
    assert.equal(decoded.name, 'Hello');
    assert.equal(decoded.files['sources/hello.move'], 'module hello::hello {}');
    assert.deepEqual(decoded.folders, ['sources']);
  });

  it('rejects a payload that is not a package', () => {
    assert.throws(() => parseShare('{"v":1,"name":"x","files":{}}'), /Move.toml/);
    assert.throws(() => parseShare('{"v":2,"name":"x","files":{"Move.toml":""}}'), /version/);
    assert.throws(() => parseShare('not json'), /damaged/);
  });
});
