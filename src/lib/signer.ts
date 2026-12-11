// SPDX-License-Identifier: GPL-3.0-only

import { decodeSuiPrivateKey, type Keypair } from '@mysten/sui/cryptography';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { Secp256k1Keypair } from '@mysten/sui/keypairs/secp256k1';
import { Secp256r1Keypair } from '@mysten/sui/keypairs/secp256r1';

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function fromScheme(scheme: string, secretKey: Uint8Array): Keypair {
  if (scheme === 'ED25519') return Ed25519Keypair.fromSecretKey(secretKey);
  if (scheme === 'Secp256k1') return Secp256k1Keypair.fromSecretKey(secretKey);
  if (scheme === 'Secp256r1') return Secp256r1Keypair.fromSecretKey(secretKey);
  throw new Error(`Unsupported key type: ${scheme}`);
}

/**
 * Accepts a `suiprivkey` bech32 key, a 32-byte hex seed, a legacy 64-byte hex secret,
 * or a 12/24-word recovery phrase. The phrase uses the standard Sui derivation path.
 */
export function createBurnerKeypair(): Ed25519Keypair {
  return new Ed25519Keypair();
}

export function keypairFromSecret(secret: string): Keypair {
  const trimmed = secret.trim();
  if (!trimmed) throw new Error('Enter a private key.');

  if (trimmed.startsWith('suiprivkey')) {
    try {
      const parsed = decodeSuiPrivateKey(trimmed);
      return fromScheme(parsed.scheme, parsed.secretKey);
    } catch {
      throw new Error('That suiprivkey value could not be read.');
    }
  }

  const words = trimmed.split(/\s+/);
  if (words.length === 12 || words.length === 24) {
    try {
      return Ed25519Keypair.deriveKeypair(words.join(' '));
    } catch {
      throw new Error('That recovery phrase could not be read.');
    }
  }

  const hex = trimmed.replace(/^0x/i, '');
  if (/^[0-9a-fA-F]+$/.test(hex) && hex.length % 2 === 0 && [64, 66, 128].includes(hex.length)) {
    let bytes = hexToBytes(hex);
    if (bytes.length === 33 && bytes[0] === 0) bytes = bytes.slice(1);
    if (bytes.length === 64) bytes = bytes.slice(0, 32);
    if (bytes.length !== 32) throw new Error('Expected a 32-byte secret key.');
    return Ed25519Keypair.fromSecretKey(bytes);
  }

  throw new Error('Paste a suiprivkey key, a hex secret, or a 12/24-word phrase.');
}
