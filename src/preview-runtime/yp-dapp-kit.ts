// SPDX-License-Identifier: GPL-3.0-only

/**
 * What '@mysten/dapp-kit-react' resolves to inside the sandboxed preview. Same hook names as dApp Kit,
 * but signing is bridged to the playground page, which asks before it signs with the active signer.
 */

import { createElement, Fragment, type ReactNode } from 'react';
import { SuiGrpcClient } from '@mysten/sui/grpc';
import { Transaction } from '@mysten/sui/transactions';

interface PreviewConfig { network: 'testnet' | 'mainnet'; address: string | null; rpcUrl: string; parentOrigin: string; signer: string | null }

const config = (globalThis as unknown as { __YP_PREVIEW__?: PreviewConfig }).__YP_PREVIEW__ ?? { network: 'testnet', address: null, rpcUrl: 'https://fullnode.testnet.sui.io:443', parentOrigin: '*', signer: null };

let client: SuiGrpcClient | null = null;
const pending = new Map<number, { resolve: (value: { digest: string }) => void; reject: (error: Error) => void }>();
let seq = 0;

if (typeof window !== 'undefined') {
  window.addEventListener('message', (event) => {
    if (event.source !== window.parent) return;
    const data = event.data as { type?: string; id?: number; ok?: boolean; digest?: string; error?: string };
    if (data?.type !== 'yp-sign-result' || typeof data.id !== 'number') return;
    const waiter = pending.get(data.id);
    pending.delete(data.id);
    if (!waiter) return;
    if (data.ok && data.digest) waiter.resolve({ digest: data.digest });
    else waiter.reject(new Error(data.error || 'The transaction was rejected.'));
  });
}

export function getClient(): SuiGrpcClient {
  client ??= new SuiGrpcClient({ network: config.network, baseUrl: config.rpcUrl });
  return client;
}

export async function signAndExecuteTransaction({ transaction }: { transaction: Transaction | string }) {
  if (!config.address) throw new Error('No signer. Connect a wallet or create a burner in the playground.');
  const tx = transaction instanceof Transaction ? transaction : Transaction.from(transaction);
  tx.setSenderIfNotSet(config.address);
  const json = await tx.toJSON();
  const id = ++seq;
  const result = await new Promise<{ digest: string }>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    window.parent.postMessage({ type: 'yp-sign', id, tx: json }, config.parentOrigin);
  });
  return { $kind: 'Transaction' as const, digest: result.digest, Transaction: { digest: result.digest } };
}

export function DAppKitProvider({ children }: { children?: ReactNode }) {
  return createElement(Fragment, null, children);
}

export function useCurrentAccount() {
  return config.address ? { address: config.address, chains: ['sui:' + config.network], label: config.signer ?? 'Playground signer' } : null;
}

export function useCurrentNetwork() {
  return config.network;
}

export function useCurrentClient() {
  return getClient();
}

export function useCurrentWallet() {
  return config.address ? { name: config.signer ?? 'Playground signer' } : null;
}

export function useDAppKit() {
  return { signAndExecuteTransaction, getClient, network: config.network };
}
