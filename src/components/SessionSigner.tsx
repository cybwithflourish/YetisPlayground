// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Keypair } from '@mysten/sui/cryptography';
import { forgetImportedKey, loadImportedKey, rememberImportedKey } from '@/lib/imported-key';
import { keypairFromSecret } from '@/lib/signer';

interface SessionSignerValue {
  address: string | null;
  keypair: Keypair | null;
  error: string | null;
  importKey: (secret: string) => boolean;
  clear: () => void;
}

const SessionSignerContext = createContext<SessionSignerValue | null>(null);

export function SessionSignerProvider({ children }: { children: ReactNode }) {
  const [keypair, setKeypair] = useState<Keypair | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setKeypair(loadImportedKey(localStorage));
  }, []);

  const value = useMemo<SessionSignerValue>(() => ({
    address: keypair?.toSuiAddress() ?? null,
    keypair,
    error,
    importKey(secret: string) {
      try {
        const next = keypairFromSecret(secret);
        rememberImportedKey(localStorage, next);
        setKeypair(next);
        setError(null);
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not read that key.');
        return false;
      }
    },
    clear() {
      forgetImportedKey(localStorage);
      setKeypair(null);
      setError(null);
    },
  }), [keypair, error]);

  return <SessionSignerContext.Provider value={value}>{children}</SessionSignerContext.Provider>;
}

export function useSessionSigner() {
  const value = useContext(SessionSignerContext);
  if (!value) throw new Error('useSessionSigner must be used inside SessionSignerProvider');
  return value;
}
