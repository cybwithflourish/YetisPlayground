// SPDX-License-Identifier: GPL-3.0-only

import type { Keypair } from '@mysten/sui/cryptography';
import { keypairFromSecret } from './signer';

export const IMPORTED_KEY_STORAGE = 'yeti-playground-imported-key';
export const KEY_KIND_STORAGE = 'yeti-playground-key-kind';

export type SessionKeyKind = 'imported' | 'burner';

type KeyStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function rememberImportedKey(storage: KeyStore, keypair: Keypair) {
  rememberSessionKey(storage, keypair, 'imported');
}

export function rememberSessionKey(storage: KeyStore, keypair: Keypair, kind: SessionKeyKind) {
  storage.setItem(IMPORTED_KEY_STORAGE, keypair.getSecretKey());
  storage.setItem(KEY_KIND_STORAGE, kind);
}

export function forgetImportedKey(storage: KeyStore) {
  storage.removeItem(IMPORTED_KEY_STORAGE);
  storage.removeItem(KEY_KIND_STORAGE);
}

export function loadImportedKey(storage: KeyStore): Keypair | null {
  return loadSessionKey(storage)?.keypair ?? null;
}

export function loadSessionKey(storage: KeyStore): { keypair: Keypair; kind: SessionKeyKind } | null {
  const value = storage.getItem(IMPORTED_KEY_STORAGE);
  if (!value) return null;
  try {
    const kind = storage.getItem(KEY_KIND_STORAGE) === 'burner' ? 'burner' : 'imported';
    return { keypair: keypairFromSecret(value), kind };
  } catch {
    storage.removeItem(IMPORTED_KEY_STORAGE);
    storage.removeItem(KEY_KIND_STORAGE);
    return null;
  }
}
