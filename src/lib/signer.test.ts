// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { createBurnerKeypair, keypairFromSecret } from './signer';

describe('keypairFromSecret', () => {
  it('reads a suiprivkey export and a hex seed', () => {
    const keypair = new Ed25519Keypair();
    assert.equal(keypairFromSecret(keypair.getSecretKey()).toSuiAddress(), keypair.toSuiAddress());

    const seed = new Uint8Array(32).fill(7);
    assert.equal(
      keypairFromSecret('07'.repeat(32)).toSuiAddress(),
      Ed25519Keypair.fromSecretKey(seed).toSuiAddress(),
    );
  });

  it('reads a recovery phrase', () => {
    const phrase = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
    assert.equal(keypairFromSecret(phrase).toSuiAddress(), Ed25519Keypair.deriveKeypair(phrase).toSuiAddress());
  });

  it('makes an Ed25519 burner that can be imported again', () => {
    const burner = createBurnerKeypair();
    assert.equal(keypairFromSecret(burner.getSecretKey()).toSuiAddress(), burner.toSuiAddress());
    assert.equal(createBurnerKeypair().toSuiAddress() === burner.toSuiAddress(), false);
  });

  it('rejects garbage without echoing it back', () => {
    const secret = 'not-a-real-key-value';
    assert.throws(() => keypairFromSecret(secret), /suiprivkey|phrase|hex/);
    assert.throws(() => keypairFromSecret(secret), (error: unknown) => {
      assert.equal(error instanceof Error && error.message.includes(secret), false);
      return true;
    });
  });
});
