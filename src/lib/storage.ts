// SPDX-License-Identifier: GPL-3.0-only

import { indexedDbBackend, type ProjectBackend } from './project-db';
import { templates } from './templates';
import type { FileMap, Project, ProjectOrigin } from './types';

/** The old home of every project. Read once, moved into IndexedDB, then cleared. */
export const LEGACY_STORAGE_KEY = 'yeti-playground-projects';
const MIGRATED_KEY = 'migratedFromLocalStorage';

interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type StorageMode = 'indexeddb' | 'localstorage' | 'memory';

interface StorageState {
  mode: StorageMode;
  backend: ProjectBackend | null;
  legacy: KeyValueStore | null;
  cache: Project[] | null;
  /** Last object written per id. Only projects whose object changed are written again. */
  persisted: Map<string, Project>;
  queue: Promise<void>;
  error: string | null;
  ready: Promise<void> | null;
}

const state: StorageState = {
  mode: 'memory',
  backend: null,
  legacy: null,
  cache: null,
  persisted: new Map(),
  queue: Promise.resolve(),
  error: null,
  ready: null,
};

function sortProjects(projects: Project[]): Project[] {
  return [...projects].sort((a, b) => b.lastEdited - a.lastEdited);
}

function browserLocalStorage(): KeyValueStore | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function readLegacy(store: KeyValueStore | null): Project[] {
  if (!store) return [];
  try {
    const raw = store.getItem(LEGACY_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as Project[]).filter((item) => item && typeof item.id === 'string') : [];
  } catch {
    return [];
  }
}

/** Legacy projects win only when they are newer than the copy already in IndexedDB. */
export function mergeLegacyProjects(current: Project[], legacy: Project[]): { projects: Project[]; changed: Project[] } {
  const byId = new Map(current.map((project) => [project.id, project]));
  const changed: Project[] = [];
  for (const project of legacy) {
    const existing = byId.get(project.id);
    if (!existing || (project.lastEdited ?? 0) > (existing.lastEdited ?? 0)) {
      byId.set(project.id, project);
      changed.push(project);
    }
  }
  return { projects: sortProjects([...byId.values()]), changed };
}

export interface InitStorageOptions {
  /** Defaults to IndexedDB in the browser. Pass null to force the localStorage fallback. */
  backend?: ProjectBackend | null;
  /** Defaults to window.localStorage. */
  legacy?: KeyValueStore | null;
}

async function setup(options: InitStorageOptions): Promise<void> {
  const legacy = options.legacy !== undefined ? options.legacy : browserLocalStorage();
  state.legacy = legacy;
  state.persisted = new Map();
  state.queue = Promise.resolve();
  state.error = null;

  let backend: ProjectBackend | null = null;
  if (options.backend !== undefined) {
    backend = options.backend;
  } else if (typeof indexedDB !== 'undefined') {
    try {
      backend = await indexedDbBackend(indexedDB);
    } catch {
      backend = null;
    }
  }

  if (!backend) {
    state.backend = null;
    state.mode = legacy ? 'localstorage' : 'memory';
    state.cache = sortProjects(readLegacy(legacy));
    for (const project of state.cache) state.persisted.set(project.id, project);
    return;
  }

  try {
    const stored = await backend.getAll();
    const legacyProjects = readLegacy(legacy);
    const merged = mergeLegacyProjects(stored, legacyProjects);
    if (merged.changed.length > 0) await backend.put(merged.changed);
    if (legacyProjects.length > 0) {
      await backend.setMeta(MIGRATED_KEY, String(Date.now()));
      // Everything is in IndexedDB now. Clearing frees the 5 MB localStorage quota for settings.
      legacy?.removeItem(LEGACY_STORAGE_KEY);
    }
    state.backend = backend;
    state.mode = 'indexeddb';
    state.cache = merged.projects;
    for (const project of state.cache) state.persisted.set(project.id, project);
  } catch {
    state.backend = null;
    state.mode = legacy ? 'localstorage' : 'memory';
    state.cache = sortProjects(readLegacy(legacy));
    for (const project of state.cache) state.persisted.set(project.id, project);
  }
}

/**
 * Loads saved projects into memory. Call once before the first loadProjects on a page.
 * Repeated calls share the first load. On the server it resolves right away with no projects.
 */
export function initStorage(options?: InitStorageOptions): Promise<void> {
  if (options) {
    state.ready = setup(options);
    return state.ready;
  }
  if (!state.ready) {
    if (typeof window === 'undefined') return Promise.resolve();
    state.ready = setup({});
  }
  return state.ready;
}

export function storageMode(): StorageMode {
  return state.mode;
}

/** The last write failure, such as a full disk. Null when every write landed. */
export function storageError(): string | null {
  return state.error;
}

/** Resolves when every queued write has reached storage. */
export function flushStorage(): Promise<void> {
  return state.queue;
}

/** Test helper: forget the loaded state. */
export function resetStorageForTests() {
  state.mode = 'memory';
  state.backend = null;
  state.legacy = null;
  state.cache = null;
  state.persisted = new Map();
  state.queue = Promise.resolve();
  state.error = null;
  state.ready = null;
}

export function createProject(name: string, templateKey: keyof typeof templates = 'helloWorld'): Project {
  return createProjectFromFiles(name, { ...templates[templateKey].files }, { kind: 'template' });
}

export function createProjectFromFiles(name: string, files: FileMap, origin?: ProjectOrigin): Project {
  return {
    id: crypto.randomUUID(),
    name,
    files,
    lastEdited: Date.now(),
    origin,
  };
}

export function getProject(id: string): Project | null {
  return loadProjects().find((project) => project.id === id) ?? null;
}

export function loadProjects(): Project[] {
  if (state.cache) return sortProjects(state.cache);
  if (typeof window === 'undefined') return [];
  // Not loaded yet: read the legacy list so nothing looks empty before initStorage finishes.
  return sortProjects(readLegacy(browserLocalStorage()));
}

/** Puts `next` into the saved list without dropping the other projects. */
export function mergeProject(stored: Project[], next: Project): Project[] {
  const list = stored.some((item) => item.id === next.id)
    ? stored.map((item) => (item.id === next.id ? next : item))
    : [next, ...stored];
  return list.sort((a, b) => b.lastEdited - a.lastEdited);
}

export function removeProject(stored: Project[], id: string): Project[] {
  return stored.filter((project) => project.id !== id);
}

export function withProjectName(project: Project, name: string): Project | string {
  const trimmed = name.trim();
  if (!trimmed) return 'Give the project a name.';
  if (trimmed.length > 80) return 'Use a name under 80 characters.';
  return { ...project, name: trimmed, lastEdited: Date.now() };
}

export function duplicateProject(project: Project): Project {
  const copy = JSON.parse(JSON.stringify(project)) as Project;
  return {
    ...copy,
    id: crypto.randomUUID(),
    name: (project.name + ' copy').slice(0, 80),
    lastEdited: Date.now(),
    // A copy is a new local project. It does not push to the original repository.
    git: undefined,
  };
}

/** Which saved projects need a write, and which ids are gone. */
export function storageDiff(previous: Map<string, Project>, next: Project[]): { put: Project[]; remove: string[] } {
  const put = next.filter((project) => previous.get(project.id) !== project);
  const ids = new Set(next.map((project) => project.id));
  const remove = [...previous.keys()].filter((id) => !ids.has(id));
  return { put, remove };
}

export function saveProjects(projects: Project[]) {
  state.cache = sortProjects(projects);

  if (state.mode === 'indexeddb' && state.backend) {
    const backend = state.backend;
    const { put, remove } = storageDiff(state.persisted, projects);
    state.persisted = new Map(projects.map((project) => [project.id, project]));
    if (put.length === 0 && remove.length === 0) return;
    state.queue = state.queue
      .then(async () => {
        await backend.put(put);
        await backend.remove(remove);
        state.error = null;
      })
      .catch((err: unknown) => {
        state.error = err instanceof Error ? err.message : String(err);
      });
    return;
  }

  const legacy = state.legacy ?? browserLocalStorage();
  if (!legacy) return;
  try {
    legacy.setItem(LEGACY_STORAGE_KEY, JSON.stringify(projects));
    state.error = null;
  } catch (err) {
    state.error = err instanceof Error ? err.message : String(err);
  }
}
