// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { zipTextFiles } from './save-package';
import { addFolder, cleanFilePath, duplicatePath, movedPath, renameTree } from './project-files';

describe('cleanFilePath', () => {
  it('keeps a nested file name', () => {
    assert.equal(cleanFilePath(' sources/coin.move '), 'sources/coin.move');
    assert.equal(cleanFilePath('/sources/coin.move'), 'sources/coin.move');
  });

  it('rejects a path that climbs out of the project', () => {
    assert.equal(cleanFilePath('../secret.move'), null);
    assert.equal(cleanFilePath('sources/../coin.move'), null);
    assert.equal(cleanFilePath(''), null);
  });
});

describe('file tree edits', () => {
  it('renames a file and a folder', () => {
    const files = { 'sources/hello.move': 'module hello;', 'Move.toml': '' };
    const renamed = renameTree(files, [], 'sources/hello.move', 'sources/coin.move');
    assert.equal(typeof renamed, 'object');
    if (typeof renamed === 'string') return;
    assert.equal(renamed.files['sources/coin.move'], 'module hello;');
    assert.equal(renamed.renames.get('sources/hello.move'), 'sources/coin.move');

    const folder = renameTree(renamed.files, ['tests'], 'sources', 'contracts');
    assert.equal(typeof folder, 'object');
    if (typeof folder === 'string') return;
    assert.equal(folder.files['contracts/coin.move'], 'module hello;');
    assert.equal(renameTree(files, [], 'sources', 'sources/nested'), 'A folder cannot move inside itself.');
  });

  it('duplicates, moves, and adds an empty folder', () => {
    const files = { 'sources/hello.move': 'a' };
    assert.equal(duplicatePath(files, 'sources/hello.move'), 'sources/hello_copy.move');
    assert.equal(movedPath('sources/hello.move', 'tests'), 'tests/hello.move');
    const added = addFolder([], files, 'tests');
    assert.deepEqual(added, { folders: ['tests'] });
    assert.equal(addFolder(['tests'], files, 'tests'), 'That folder is already in the project.');
  });

  it('packs text files into a zip', async () => {
    const bytes = new Uint8Array(await zipTextFiles({ 'sources/hello.move': 'module hello;' }).arrayBuffer());
    assert.equal(bytes[0], 0x50);
    assert.equal(bytes[1], 0x4b);
    assert.equal(String.fromCharCode(...bytes.slice(30, 48)), 'sources/hello.move');
  });
});
