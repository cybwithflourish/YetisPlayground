// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildMoveCall, buildUpgradeTransaction, callParameters, describeType, packageModules, readExecution, upgradeCapId } from './interact';

const counter = packageModules({
  modules: [{
    name: 'counter',
    functions: [{
      name: 'increment',
      visibility: 2,
      isEntry: true,
      typeParameters: [],
      parameters: [
        {
          reference: 2,
          body: { type: 10, typeName: '0xabc::counter::Counter', typeParameterInstantiation: [] },
        },
        { body: { type: 6 } },
        {
          reference: 2,
          body: { type: 10, typeName: '0x2::tx_context::TxContext', typeParameterInstantiation: [] },
        },
      ],
      returns: [{ body: { type: 9, typeParameterInstantiation: [{ type: 3 }] } }],
    }],
  }],
});

describe('package interaction', () => {
  it('reads modules and skips TxContext when building a call', () => {
    const fn = counter[0]?.functions[0];
    assert.ok(fn);
    assert.equal(fn.visibility, 'public');
    assert.equal(describeType(fn.parameters[0]), '&mut 0xabc::counter::Counter');
    const parameters = callParameters(fn);
    assert.deepEqual(parameters.map((item) => item.txContext), [false, false, true]);
    const tx = buildMoveCall({
      packageId: '0xabc',
      module: 'counter',
      functionName: 'increment',
      sender: '0x0000000000000000000000000000000000000000000000000000000000000002',
      typeArguments: [],
      parameters,
      values: ['0x1234', '7', ''],
    });
    assert.equal(tx.getData().sender, '0x0000000000000000000000000000000000000000000000000000000000000002');
    assert.equal(tx.getData().commands.length, 1);
  });

  it('finds an UpgradeCap and builds an upgrade transaction', () => {
    const packageId = '0x00000000000000000000000000000000000000000000000000000000000000aa';
    const capId = '0x00000000000000000000000000000000000000000000000000000000000000bb';
    const cap = upgradeCapId({
      [packageId]: 'package',
      [capId]: '0x2::package::UpgradeCap',
    });
    assert.equal(cap, capId);
    const tx = buildUpgradeTransaction({
      modules: ['AQID'],
      dependencies: ['0x0000000000000000000000000000000000000000000000000000000000000002'],
      packageId,
      upgradeCapId: capId,
      sender: '0x0000000000000000000000000000000000000000000000000000000000000002',
      digest: [1, 2, 3],
    });
    assert.equal(tx.getData().commands.length, 3);
  });

  it('reads gas, events, and created objects from an execution result', () => {
    const view = readExecution({
      $kind: 'Transaction',
      Transaction: {
        digest: 'abc',
        status: { success: true, error: null },
        effects: {
          gasUsed: { computationCost: '1000', storageCost: '2000', storageRebate: '500' },
          changedObjects: [
            { objectId: '0xpkg', outputState: 'PackageWrite', idOperation: 'Created' },
            { objectId: '0xcap', outputState: 'ObjectWrite', idOperation: 'Created' },
          ],
        },
        events: [{ eventType: '0x2::coin::Mint', json: { amount: '1' } }],
        objectTypes: { '0xcap': '0x2::package::UpgradeCap' },
      },
      commandResults: [{ returnValues: [{ bcs: Uint8Array.from([255]) }] }],
    });
    assert.equal(view.ok, true);
    assert.equal(view.digest, 'abc');
    assert.equal(view.packageId, '0xpkg');
    assert.equal(view.upgradeCapId, '0xcap');
    assert.equal(view.gas, '0.0000025 SUI');
    assert.equal(view.events[0]?.json, '{"amount":"1"}');
    assert.equal(view.returns[0], '0xff');
  });
});
