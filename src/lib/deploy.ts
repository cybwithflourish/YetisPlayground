// SPDX-License-Identifier: GPL-3.0-only

import { Transaction } from '@mysten/sui/transactions';
import { normalizeDependencyId } from './packages';
import type { NetworkName } from './types';

export interface ChangedObjectLike {
  objectId: string;
  outputState: string;
  idOperation: string;
}

export function packageIdFromEffects(changedObjects: ChangedObjectLike[]): string | undefined {
  const published = changedObjects.find((object) => object.outputState === 'PackageWrite' && object.idOperation === 'Created')
    ?? changedObjects.find((object) => object.outputState === 'PackageWrite');
  return published?.objectId;
}

export function buildPublishTransaction(input: { modules: string[]; dependencies: string[]; sender: string }): Transaction {
  if (input.modules.length === 0) throw new Error('Build produced no modules to publish.');
  const tx = new Transaction();
  tx.setSender(input.sender);
  const [upgradeCap] = tx.publish({
    modules: input.modules,
    dependencies: input.dependencies.map(normalizeDependencyId),
  });
  tx.transferObjects([upgradeCap], input.sender);
  return tx;
}

export function explorerTxUrl(network: NetworkName, digest: string): string {
  return `https://suiscan.xyz/${network}/tx/${digest}`;
}

export function explorerObjectUrl(network: NetworkName, objectId: string): string {
  return `https://suiscan.xyz/${network}/object/${objectId}`;
}

interface TxBody {
  digest: string;
  status: { success: boolean; error: { message: string } | null };
  effects?: { changedObjects: ChangedObjectLike[] };
}

export function readDeployOutcome(result: {
  $kind: 'Transaction' | 'FailedTransaction';
  Transaction?: TxBody;
  FailedTransaction?: TxBody;
}): { ok: true; digest: string; packageId?: string } | { ok: false; error: string } {
  const tx = result.$kind === 'Transaction' ? result.Transaction : result.FailedTransaction;
  if (!tx) return { ok: false, error: 'Deploy failed.' };
  if (!tx.status.success) return { ok: false, error: tx.status.error?.message ?? 'Deploy failed.' };
  return {
    ok: true,
    digest: tx.digest,
    packageId: packageIdFromEffects(tx.effects?.changedObjects ?? []),
  };
}
