// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { COMPATIBLE_FRAMEWORK_REV, ensureFramework, pinFrameworkRev, stripLockConflicts } from './framework';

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
  it('names Sui and MoveStdlib when the manifest leaves dependencies empty', () => {
    const result = ensureFramework({ 'Move.toml': suiIntents, 'Move.lock': 'version = 3\n' }, 'testnet');
    assert.match(result.files['Move.toml'], /Sui = \{ git = "https:\/\/github.com\/MystenLabs\/sui.git"/);
    assert.match(result.files['Move.toml'], /subdir = "crates\/sui-framework\/packages\/move-stdlib"/);
    assert.match(result.files['Move.toml'], /rev = "framework\/testnet"/);
    assert.equal(result.files['Move.lock'], 'version = 3\n');
    assert.equal(result.notes.length, 1);
  });

  it('keeps the first side of a lockfile merge conflict', () => {
    const result = ensureFramework({ 'Move.toml': suirify, 'Move.lock': conflictedLock }, 'mainnet');
    assert.match(result.files['Move.lock'], /rev = "563c15820b27dec9cbe75f826a3b6243ef44da1a"/);
    assert.equal(result.files['Move.lock'].includes('<<<<<<<'), false);
    assert.equal(result.files['Move.lock'].includes('22f9fc9781732d651e18384c9a8eb1dabddf73a6'), false);
    assert.match(result.files['Move.toml'], /rev = "framework\/mainnet"/);
    assert.equal(result.notes.length, 2);
  });

  it('leaves a package that already depends on the framework alone', () => {
    const toml = `[dependencies]\nSui = { git = "https://github.com/MystenLabs/sui.git", subdir = "crates/sui-framework/packages/sui-framework", rev = "framework/testnet" }\n`;
    const result = ensureFramework({ 'Move.toml': toml }, 'testnet');
    assert.equal(result.files['Move.toml'], toml);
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
