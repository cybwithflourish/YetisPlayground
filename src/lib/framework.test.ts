// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  COMPATIBLE_FRAMEWORK_REV,
  dropImplicitStdlib,
  ensureFramework,
  isImplicitFrameworkError,
  pinFrameworkRev,
  stripLockConflicts,
  withImplicitFramework,
} from './framework';

const suiIntents = `[package]
name = "sui_intents"
edition = "2024.beta"

[addresses]
sui_intents = "0x0"
`;

const suirify = `[package]
name = "suirify"
edition = "2024.beta"

[dependencies]

# For remote import, use the { git = "...", subdir = "...", rev = "..." }.

[addresses]
suirify = "0x0"
`;

const conflictedLock = `[pinned.testnet.Sui]
<<<<<<< HEAD
source = { git = "https://github.com/MystenLabs/sui.git", subdir = "crates/sui-framework/packages/sui-framework", rev = "563c15820b27dec9cbe75f826a3b6243ef44da1a" }
=======
source = { git = "https://github.com/MystenLabs/sui.git", subdir = 'crates\\sui-framework\\packages\\sui-framework', rev = "22f9fc9781732d651e18384c9a8eb1dabddf73a6" }
>>>>>>> 83192490137af75066d5e12925e53922bb23da55
use_environment = "testnet"
`;

describe('ensureFramework', () => {
  it('leaves an empty [dependencies] alone so the builder supplies the implicit framework', () => {
    const result = ensureFramework({ 'Move.toml': suiIntents, 'Move.lock': 'version = 3\n' });
    assert.equal(result.files['Move.toml'], suiIntents);
    assert.equal(result.files['Move.toml'].includes('MoveStdlib'), false);
    assert.equal(result.files['Move.lock'], 'version = 3\n');
    assert.deepEqual(result.notes, []);
  });

  it('keeps the first side of a lockfile merge conflict', () => {
    const result = ensureFramework({ 'Move.toml': suirify, 'Move.lock': conflictedLock });
    assert.match(result.files['Move.lock'], /rev = "563c15820b27dec9cbe75f826a3b6243ef44da1a"/);
    assert.equal(result.files['Move.lock'].includes('<<<<<<<'), false);
    assert.equal(result.files['Move.lock'].includes('22f9fc9781732d651e18384c9a8eb1dabddf73a6'), false);
    assert.equal(result.files['Move.toml'], suirify);
    assert.equal(result.notes.length, 1);
  });

  it('leaves a package that already depends on the framework alone', () => {
    const toml = `[dependencies]\nSui = { git = "https://github.com/MystenLabs/sui.git", subdir = "crates/sui-framework/packages/sui-framework", rev = "framework/testnet" }\n`;
    const result = ensureFramework({ 'Move.toml': toml });
    assert.equal(result.files['Move.toml'], toml);
    assert.deepEqual(result.notes, []);
  });

  it('drops a named MystenLabs MoveStdlib, which the builder rejects as implicit', () => {
    const toml = [
      '[dependencies]',
      'Sui = { git = "https://github.com/MystenLabs/sui.git", subdir = "crates/sui-framework/packages/sui-framework", rev = "framework/testnet" }',
      'MoveStdlib = { git = "https://github.com/MystenLabs/sui.git", subdir = "crates/sui-framework/packages/move-stdlib", rev = "framework/testnet" }',
      '',
      '[addresses]',
      'demo = "0x0"',
      '',
    ].join('\n');
    const result = ensureFramework({ 'Move.toml': toml });
    assert.equal(result.files['Move.toml'].includes('MoveStdlib'), false);
    assert.match(result.files['Move.toml'], /^Sui = /m);
    assert.match(result.files['Move.toml'], /\[addresses\]\ndemo = "0x0"/);
    assert.equal(result.notes.length, 1);
  });
});

describe('dropImplicitStdlib', () => {
  it('keeps a MoveStdlib that is not the MystenLabs one', () => {
    const toml = '[dependencies]\nMoveStdlib = { local = "../stdlib" }\n';
    assert.equal(dropImplicitStdlib(toml), toml);
  });

  it('ignores MoveStdlib outside [dependencies]', () => {
    const toml = '[dev-dependencies]\nMoveStdlib = { git = "https://github.com/MystenLabs/sui.git", subdir = "crates/sui-framework/packages/move-stdlib", rev = "x" }\n';
    assert.equal(dropImplicitStdlib(toml), toml);
  });
});

describe('withImplicitFramework', () => {
  const suioutkit = [
    '[package]',
    'name = "suioutkit"',
    '',
    '[dependencies]',
    'Sui = { git = "https://github.com/MystenLabs/sui.git", subdir = "crates/sui-framework/packages/sui-framework", rev = "testnet-v1.73.1", override = true }',
    'payment_kit = { git = "https://github.com/MystenLabs/sui-payment-kit", rev = "v1" }',
    'other = { git = "https://github.com/org/sui-tools.git", subdir = "crates/sui-framework/packages/x", rev = "main" }',
    '',
  ].join('\n');

  it('recognises the builder error', () => {
    assert.equal(isImplicitFrameworkError('The `Sui` dependency is implicitly provided and should not be defined in your manifest.'), true);
    assert.equal(isImplicitFrameworkError('Dependency \'x\' has unsupported source form'), false);
    assert.equal(isImplicitFrameworkError(undefined), false);
  });

  it('removes only MystenLabs framework deps and keeps the rest', () => {
    const result = withImplicitFramework({ 'Move.toml': suioutkit });
    assert.equal(/^Sui = /m.test(result.files['Move.toml']), false);
    assert.match(result.files['Move.toml'], /^payment_kit = /m);
    assert.match(result.files['Move.toml'], /^other = /m);
    assert.equal(result.notes.length, 1);
  });

  it('is a no-op without a named framework', () => {
    const result = withImplicitFramework({ 'Move.toml': suiIntents });
    assert.equal(result.files['Move.toml'], suiIntents);
    assert.deepEqual(result.notes, []);
  });
});

describe('stripLockConflicts', () => {
  it('drops the side under =======', () => {
    const cleaned = stripLockConflicts(conflictedLock);
    assert.match(cleaned, /subdir = "crates\/sui-framework\/packages\/sui-framework"/);
    assert.equal(cleaned.includes('crates\\sui'), false);
  });
});

describe('pinFrameworkRev', () => {
  it('pins framework/<network> to the builder compatible tag', () => {
    const toml = `[dependencies]\nSui = { git = "https://github.com/MystenLabs/sui.git", subdir = "crates/sui-framework/packages/sui-framework", rev = "framework/testnet" }\nOther = { git = "https://github.com/org/x.git", rev = "framework/testnet" }\n`;
    const result = pinFrameworkRev({ 'Move.toml': toml }, 'testnet');
    assert.match(result.files['Move.toml'], new RegExp(`rev = "${COMPATIBLE_FRAMEWORK_REV.testnet}"`));
    assert.match(result.files['Move.toml'], /org\/x\.git", rev = "framework\/testnet"/);
    assert.equal(result.notes.length, 1);
  });

  it('leaves explicit commit pins alone', () => {
    const toml = `[dependencies]\nSui = { git = "https://github.com/MystenLabs/sui.git", subdir = "crates/sui-framework/packages/sui-framework", rev = "22f9fc9781732d651e18384c9a8eb1dabddf73a6" }\n`;
    const result = pinFrameworkRev({ 'Move.toml': toml }, 'mainnet');
    assert.equal(result.files['Move.toml'], toml);
    assert.deepEqual(result.notes, []);
  });
});
