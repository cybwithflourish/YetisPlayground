// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Keypair } from '@mysten/sui/cryptography';
import { forgetImportedKey, loadSessionKey, rememberSessionKey, type SessionKeyKind } from '@/lib/imported-key';
import { createBurnerKeypair, keypairFromSecret } from '@/lib/signer';

interface SessionSignerValue {
  address: string | null;
  keypair: Keypair | null;
  kind: SessionKeyKind | null;
  secret: string | null;
  error: string | null;
  importKey: (secret: string) => boolean;
  createBurner: () => void;
  clear: () => void;
}

const SessionSignerContext = createContext<SessionSignerValue | null>(null);

export function SessionSignerProvider({ children }: { children: ReactNode }) {
  const [keypair, setKeypair] = useState<Keypair | null>(null);
  const [kind, setKind] = useState<SessionKeyKind | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const loaded = loadSessionKey(localStorage);
    setKeypair(loaded?.keypair ?? null);
    setKind(loaded?.kind ?? null);
  }, []);

  const value = useMemo<SessionSignerValue>(() => ({
    address: keypair?.toSuiAddress() ?? null,
    keypair,
    kind,
    secret: keypair?.getSecretKey() ?? null,
    error,
    importKey(secret: string) {
      try {
        const next = keypairFromSecret(secret);
        rememberSessionKey(localStorage, next, 'imported');
        setKeypair(next);
        setKind('imported');
        setError(null);
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not read that key.');
        return false;
      }
    },
    createBurner() {
      const next = createBurnerKeypair();
      rememberSessionKey(localStorage, next, 'burner');
      setKeypair(next);
      setKind('burner');
      setError(null);
    },
    clear() {
      forgetImportedKey(localStorage);
      setKeypair(null);
      setKind(null);
      setError(null);
    },
  }), [keypair, kind, error]);

  return <SessionSignerContext.Provider value={value}>{children}</SessionSignerContext.Provider>;
}

export function useSessionSigner() {
  const value = useContext(SessionSignerContext);
  if (!value) throw new Error('useSessionSigner must be used inside SessionSignerProvider');
  return value;
}
