// SPDX-License-Identifier: GPL-3.0-only

import type { Project } from './types';

/** Where projects live. IndexedDB in the browser; an in-memory map in tests. */
export interface ProjectBackend {
  getAll(): Promise<Project[]>;
  put(projects: Project[]): Promise<void>;
  remove(ids: string[]): Promise<void>;
  getMeta(key: string): Promise<string | undefined>;
  setMeta(key: string, value: string): Promise<void>;
}

export const DB_NAME = 'yeti-playground';
const DB_VERSION = 1;
const PROJECTS = 'projects';
const META = 'meta';

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB transaction failed.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction was aborted.'));
  });
}

export function openProjectDb(factory: IDBFactory, name = DB_NAME): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(name, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PROJECTS)) db.createObjectStore(PROJECTS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB could not open.'));
    request.onblocked = () => reject(new Error('IndexedDB is blocked by another tab.'));
  });
}

export async function indexedDbBackend(factory: IDBFactory, name = DB_NAME): Promise<ProjectBackend> {
  const db = await openProjectDb(factory, name);
  return {
    async getAll() {
      const transaction = db.transaction(PROJECTS, 'readonly');
      return requestResult(transaction.objectStore(PROJECTS).getAll() as IDBRequest<Project[]>);
    },
    async put(projects) {
      if (projects.length === 0) return;
      const transaction = db.transaction(PROJECTS, 'readwrite');
      const store = transaction.objectStore(PROJECTS);
      for (const project of projects) store.put(project);
      await transactionDone(transaction);
    },
    async remove(ids) {
      if (ids.length === 0) return;
      const transaction = db.transaction(PROJECTS, 'readwrite');
      const store = transaction.objectStore(PROJECTS);
      for (const id of ids) store.delete(id);
      await transactionDone(transaction);
    },
    async getMeta(key) {
      const transaction = db.transaction(META, 'readonly');
      const value = await requestResult(transaction.objectStore(META).get(key));
      return typeof value === 'string' ? value : undefined;
    },
    async setMeta(key, value) {
      const transaction = db.transaction(META, 'readwrite');
      transaction.objectStore(META).put(value, key);
      await transactionDone(transaction);
    },
  };
}

/** Test and fallback backend. Values are cloned like IndexedDB clones them. */
export function memoryBackend(seed: Project[] = []): ProjectBackend & { snapshot(): Project[] } {
  const rows = new Map<string, Project>(seed.map((project) => [project.id, structuredClone(project)]));
  const meta = new Map<string, string>();
  return {
    async getAll() { return [...rows.values()].map((project) => structuredClone(project)); },
    async put(projects) { for (const project of projects) rows.set(project.id, structuredClone(project)); },
    async remove(ids) { for (const id of ids) rows.delete(id); },
    async getMeta(key) { return meta.get(key); },
    async setMeta(key, value) { meta.set(key, value); },
    snapshot() { return [...rows.values()].map((project) => structuredClone(project)); },
  };
}
