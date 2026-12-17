// SPDX-License-Identifier: GPL-3.0-only

import type { RunnerFileMap } from './protocol';

export interface HandoffPayload {
  session: string;
  name: string;
  files: RunnerFileMap;
  root?: string;
  parentOrigin: string;
  savedAt: number;
}

const DB_NAME = 'yp-runner-handoff';
const STORE_NAME = 'sessions';
const MAX_AGE_MS = 60 * 60 * 1000;
const FALLBACK_PREFIX = 'yp:runner:handoff:';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'session' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open handoff database.'));
  });
}

function pruneOld(store: IDBObjectStore, now: number) {
  const cursorRequest = store.openCursor();
  cursorRequest.onsuccess = () => {
    const cursor = cursorRequest.result;
    if (!cursor) return;
    const value = cursor.value as Partial<HandoffPayload> | undefined;
    if (!value || typeof value.savedAt !== 'number' || now - value.savedAt > MAX_AGE_MS) {
      cursor.delete();
    }
    cursor.continue();
  };
}

export async function saveHandoff(payload: HandoffPayload): Promise<void> {
  const now = Date.now();
  const record: HandoffPayload = { ...payload, savedAt: now };
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record);
      pruneOld(store, now);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Could not save handoff payload.'));
      tx.onabort = () => reject(tx.error ?? new Error('Handoff save aborted.'));
    });
    db.close();
    return;
  } catch {
    try {
      sessionStorage.setItem(FALLBACK_PREFIX + payload.session, JSON.stringify(record));
    } catch {
      // Ignore storage quota errors.
    }
  }
}

export async function readHandoff(session: string): Promise<HandoffPayload | null> {
  const now = Date.now();
  try {
    const db = await openDb();
    const record = await new Promise<HandoffPayload | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(session);
      getReq.onsuccess = () => resolve((getReq.result as HandoffPayload | undefined) ?? null);
      getReq.onerror = () => reject(getReq.error ?? new Error('Could not read handoff payload.'));
      pruneOld(store, now);
    });
    db.close();
    if (record && now - record.savedAt <= MAX_AGE_MS) return record;
  } catch {
    // Fall through to sessionStorage fallback.
  }
  try {
    const raw = sessionStorage.getItem(FALLBACK_PREFIX + session);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as HandoffPayload;
    if (parsed && parsed.session === session && now - parsed.savedAt <= MAX_AGE_MS) return parsed;
  } catch {
    // Ignore malformed fallback data.
  }
  return null;
}
