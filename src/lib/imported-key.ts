// SPDX-License-Identifier: GPL-3.0-only

import type { Keypair } from '@mysten/sui/cryptography';
import { keypairFromSecret } from './signer';

export const IMPORTED_KEY_STORAGE = 'yeti-playground-imported-key';

type KeyStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function rememberImportedKey(storage: KeyStore, keypair: Keypair) {
  storage.setItem(IMPORTED_KEY_STORAGE, keypair.getSecretKey());
}

export function forgetImportedKey(storage: KeyStore) {
  storage.removeItem(IMPORTED_KEY_STORAGE);
}

export function loadImportedKey(storage: KeyStore): Keypair | null {
  const value = storage.getItem(IMPORTED_KEY_STORAGE);
  if (!value) return null;
  try {
    return keypairFromSecret(value);
  } catch {
    storage.removeItem(IMPORTED_KEY_STORAGE);
    return null;
  }
}
