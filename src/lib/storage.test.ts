// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { indexedDbBackend, memoryBackend } from './project-db';
import {
  LEGACY_STORAGE_KEY,
  flushStorage,
  initStorage,
  loadProjects,
  mergeLegacyProjects,
  mergeProject,
  removeProject,
  resetStorageForTests,
  saveProjects,
  storageDiff,
  storageMode,
} from './storage';
import type { Project } from './types';

function memoryStorage(seed: Record<string, string> = {}) {
  const values = new Map<string, string>(Object.entries(seed));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
    has: (key: string) => values.has(key),
  };
}

function project(id: string, lastEdited: number, files: Record<string, string> = { 'Move.toml': '[package]' }): Project {
  return { id, name: id, files, lastEdited };
}

/** About 2 MB of text over 145 files, like the3rdweblabs/suioutkit. */
function bigRepo(): Record<string, string> {
  const files: Record<string, string> = {};
  for (let index = 0; index < 145; index += 1) files['src/file-' + index + '.ts'] = 'x'.repeat(14_000) + '\n';
  return files;
}

describe('project storage', () => {
  beforeEach(() => resetStorageForTests());

  it('moves localStorage projects into IndexedDB on first load and clears the old key', async () => {
    const legacy = memoryStorage({ [LEGACY_STORAGE_KEY]: JSON.stringify([project('a', 1), project('b', 5)]) });
    const backend = memoryBackend();
    await initStorage({ backend, legacy });
    assert.equal(storageMode(), 'indexeddb');
    assert.deepEqual(loadProjects().map((item) => item.id), ['b', 'a']);
    assert.deepEqual(backend.snapshot().map((item) => item.id).sort(), ['a', 'b']);
    assert.equal(legacy.has(LEGACY_STORAGE_KEY), false);
  });

  it('keeps the newer copy when a project is in both places', () => {
    const merged = mergeLegacyProjects([project('a', 10)], [project('a', 5), project('c', 1)]);
    assert.equal(merged.projects.find((item) => item.id === 'a')?.lastEdited, 10);
    assert.deepEqual(merged.changed.map((item) => item.id), ['c']);
  });

  it('stores a 2 MB, 145-file repo that localStorage would refuse', async () => {
    const factory = new IDBFactory();
    const backend = await indexedDbBackend(factory, 'yp-test-big');
    await initStorage({ backend, legacy: memoryStorage() });
    const repo = project('repo', 1, bigRepo());
    saveProjects(mergeProject(loadProjects(), repo));
    await flushStorage();

    resetStorageForTests();
    await initStorage({ backend: await indexedDbBackend(factory, 'yp-test-big'), legacy: memoryStorage() });
    const loaded = loadProjects().find((item) => item.id === 'repo');
    assert.equal(Object.keys(loaded?.files ?? {}).length, 145);
    assert.ok(JSON.stringify(loaded).length > 2_000_000);
  });

  it('writes only projects that changed and deletes removed ones', async () => {
    const backend = memoryBackend([project('a', 1), project('b', 2)]);
    await initStorage({ backend, legacy: memoryStorage() });
    const list = loadProjects();
    const edited = { ...list.find((item) => item.id === 'a')!, lastEdited: 9 };
    const next = removeProject(mergeProject(list, edited), 'b');
    const diff = storageDiff(new Map(list.map((item) => [item.id, item])), next);
    assert.deepEqual(diff.put.map((item) => item.id), ['a']);
    assert.deepEqual(diff.remove, ['b']);
    saveProjects(next);
    await flushStorage();
    assert.deepEqual(backend.snapshot().map((item) => [item.id, item.lastEdited]), [['a', 9]]);
  });

  it('falls back to localStorage when IndexedDB is unavailable', async () => {
    const legacy = memoryStorage({ [LEGACY_STORAGE_KEY]: JSON.stringify([project('a', 1)]) });
    await initStorage({ backend: null, legacy });
    assert.equal(storageMode(), 'localstorage');
    saveProjects(mergeProject(loadProjects(), project('b', 2)));
    const saved = JSON.parse(legacy.getItem(LEGACY_STORAGE_KEY) ?? '[]') as Project[];
    assert.deepEqual(saved.map((item) => item.id), ['b', 'a']);
  });

  it('falls back to localStorage when IndexedDB fails to read', async () => {
    const broken = { ...memoryBackend(), getAll: async () => { throw new Error('boom'); } };
    const legacy = memoryStorage({ [LEGACY_STORAGE_KEY]: JSON.stringify([project('a', 1)]) });
    await initStorage({ backend: broken, legacy });
    assert.equal(storageMode(), 'localstorage');
    assert.deepEqual(loadProjects().map((item) => item.id), ['a']);
    assert.equal(legacy.has(LEGACY_STORAGE_KEY), true);
  });

  it('returns no projects on the server before init', () => {
    assert.deepEqual(loadProjects(), []);
  });
});
