// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { forgetImportedKey, loadImportedKey, rememberImportedKey } from './imported-key';
import { mergeProject, removeProject } from './storage';
import type { Project } from './types';

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

function project(id: string, lastEdited: number): Project {
  return { id, name: id, files: { 'Move.toml': 'name' }, lastEdited };
}

describe('imported key', () => {
  it('restores the same address after it is stored', () => {
    const storage = memoryStorage();
    const keypair = new Ed25519Keypair();
    rememberImportedKey(storage, keypair);
    assert.equal(loadImportedKey(storage)?.toSuiAddress(), keypair.toSuiAddress());
    forgetImportedKey(storage);
    assert.equal(loadImportedKey(storage), null);
  });

  it('drops a stored value that is not a key', () => {
    const storage = memoryStorage();
    storage.setItem('yeti-playground-imported-key', 'not-a-key');
    assert.equal(loadImportedKey(storage), null);
    assert.equal(storage.getItem('yeti-playground-imported-key'), null);
  });
});

describe('recent projects', () => {
  it('updates one project and keeps the others', () => {
    const older = project('older', 1);
    const current = project('current', 2);
    const edited = { ...current, lastEdited: 3, activeFile: 'sources/checkout.move' };
    assert.deepEqual(mergeProject([older, current], edited).map((item) => item.id), ['current', 'older']);
    assert.equal(mergeProject([older, current], edited)[0].activeFile, 'sources/checkout.move');
  });

  it('removes one saved project and keeps the rest', () => {
    const older = project('older', 1);
    const current = project('current', 2);
    assert.deepEqual(removeProject([older, current], 'older').map((item) => item.id), ['current']);
    assert.deepEqual(removeProject([older, current], 'missing'), [older, current]);
  });
});
