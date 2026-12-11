// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deploymentsFor, readDeployments, rememberDeployment, saveDeployments } from './deployments';

describe('deployments', () => {
  it('keeps the latest package and cap for a project and network', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
    };
    const next = rememberDeployment([], {
      projectId: 'p',
      network: 'testnet',
      packageId: '0x1',
      upgradeCapId: '0xcap',
      at: 2,
    });
    const replaced = rememberDeployment(next, {
      projectId: 'p',
      network: 'testnet',
      packageId: '0x1',
      upgradeCapId: '0xcap2',
      at: 3,
    });
    saveDeployments(storage, replaced);
    const loaded = readDeployments(storage);
    assert.equal(deploymentsFor(loaded, 'p', 'testnet')[0]?.upgradeCapId, '0xcap2');
    assert.equal(deploymentsFor(loaded, 'p', 'mainnet').length, 0);
  });
});
