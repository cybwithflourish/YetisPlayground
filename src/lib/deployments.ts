// SPDX-License-Identifier: GPL-3.0-only

import type { NetworkName } from './types';

export const DEPLOYMENTS_KEY = 'yeti-playground-deployments';
const MAX_DEPLOYMENTS = 40;

export interface DeploymentRecord {
  projectId: string;
  network: NetworkName;
  packageId: string;
  upgradeCapId?: string;
  digest?: string;
  at: number;
}

type KeyStore = Pick<Storage, 'getItem' | 'setItem'>;

export function readDeployments(storage: Pick<Storage, 'getItem'>): DeploymentRecord[] {
  try {
    const raw = storage.getItem(DEPLOYMENTS_KEY);
    const parsed = raw ? JSON.parse(raw) as unknown : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isDeployment);
  } catch {
    return [];
  }
}

export function deploymentsFor(records: readonly DeploymentRecord[], projectId: string, network: NetworkName): DeploymentRecord[] {
  return records
    .filter((record) => record.projectId === projectId && record.network === network)
    .sort((a, b) => b.at - a.at);
}

export function rememberDeployment(records: readonly DeploymentRecord[], next: DeploymentRecord): DeploymentRecord[] {
  const rest = records.filter((record) => !(
    record.projectId === next.projectId
    && record.network === next.network
    && record.packageId === next.packageId
  ));
  return [next, ...rest].slice(0, MAX_DEPLOYMENTS);
}

export function saveDeployments(storage: KeyStore, records: readonly DeploymentRecord[]) {
  storage.setItem(DEPLOYMENTS_KEY, JSON.stringify(records));
}

function isDeployment(value: unknown): value is DeploymentRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<DeploymentRecord>;
  return typeof record.projectId === 'string'
    && (record.network === 'testnet' || record.network === 'mainnet')
    && typeof record.packageId === 'string'
    && typeof record.at === 'number';
}
