// SPDX-License-Identifier: GPL-3.0-only

import type { FileMap, NetworkName } from './types';

/**
 * The in-browser builder (@zktx.io/sui-move-builder 0.5.x) ships a Sui 1.7x compiler and VM.
 * The moving `framework/<network>` branches now carry framework bytecode that this VM rejects
 * (bytecode verification fails on build and every #[test] aborts with UNEXPECTED_VERIFIER_ERROR).
 * Builds pin the framework to the newest release tag this builder verifies and runs. Published
 * packages still link to the live 0x1/0x2 framework on chain, which is upgrade compatible.
 */
export const COMPATIBLE_FRAMEWORK_REV: Record<NetworkName, string> = {
  testnet: 'testnet-v1.73.1',
  mainnet: 'mainnet-v1.73.2',
};

/** Rewrites MystenLabs `framework/<network>` revs to the pinned tag the builder supports. */
export function pinFrameworkRev(files: FileMap, network: NetworkName): { files: FileMap; notes: string[] } {
  const toml = files['Move.toml'];
  if (!toml) return { files, notes: [] };
  const rev = COMPATIBLE_FRAMEWORK_REV[network];
  const next = toml
    .split('\n')
    .map((line) => (line.includes('MystenLabs/sui') ? line.replace(/rev\s*=\s*["']framework\/(testnet|mainnet|devnet)["']/g, `rev = "${rev}"`) : line))
    .join('\n');
  if (next === toml) return { files, notes: [] };
  return {
    files: { ...files, 'Move.toml': next },
    notes: [`Framework pinned to ${rev} (newest release the in-browser compiler supports)`],
  };
}

/**
 * Packages from the sui CLI often leave [dependencies] empty: Sui and MoveStdlib are implicit and
 * Move.lock records the pin. The builder (0.5.x) supplies those implicit packages itself, at a
 * framework its VM verifies. Naming them in the manifest now breaks the build:
 *   input_validation: The `MoveStdlib` dependency is implicitly provided and should not be defined in your manifest.
 * So this only repairs Move.lock merge conflicts and drops a named MystenLabs MoveStdlib.
 */
export function ensureFramework(files: FileMap): { files: FileMap; notes: string[] } {
  const toml = files['Move.toml'];
  if (!toml) return { files, notes: [] };

  const notes: string[] = [];
  let next = files;
  const lock = files['Move.lock'];
  if (lock?.includes('<<<<<<<')) {
    const cleaned = stripLockConflicts(lock);
    next = { ...next, 'Move.lock': cleaned };
    notes.push('Move.lock still had a merge conflict, so this build kept the first side.');
  }

  const manifest = dropImplicitStdlib(toml);
  if (manifest !== toml) {
    next = { ...next, 'Move.toml': manifest };
    notes.push('Left out the MoveStdlib dependency. It comes with Sui, and the compiler rejects it when named.');
  }
  return { files: next, notes };
}

const IMPLICIT_ERROR = /dependency is implicitly provided and should not be defined/i;

/** True for the builder error raised when the manifest names a framework package it supplies itself. */
export function isImplicitFrameworkError(message: string | undefined): boolean {
  return !!message && IMPLICIT_ERROR.test(message);
}

/**
 * Drops MystenLabs framework git deps (Sui, MoveStdlib, SuiSystem, Bridge...) from [dependencies].
 * Used when a dependency relies on the implicit framework, which the builder will not mix with a
 * named one. The builder then links its own framework for the whole graph.
 */
export function withImplicitFramework(files: FileMap): { files: FileMap; notes: string[] } {
  const toml = files['Move.toml'];
  if (!toml) return { files, notes: [] };
  const next = filterDependencyLines(toml, (code) => /^[A-Za-z_][A-Za-z0-9_]*\s*=/.test(code)
    && /MystenLabs\/sui(\.git)?["/]/i.test(code)
    && code.includes('crates/sui-framework/packages/'));
  if (next === toml) return { files, notes: [] };
  return {
    files: { ...files, 'Move.toml': next },
    notes: ['A dependency uses the implicit Sui framework, so this build links the framework implicitly too.'],
  };
}

function filterDependencyLines(toml: string, drop: (code: string) => boolean): string {
  const match = toml.match(/(^|\n)\[dependencies\][ \t]*\r?\n([\s\S]*?)(?=\n\[|$)/);
  if (!match || match.index === undefined) return toml;
  const body = match[2];
  const kept = body
    .split('\n')
    .filter((line) => !drop(line.replace(/#.*$/, '').trim()))
    .join('\n');
  if (kept === body) return toml;
  const start = match.index + match[0].length - body.length;
  return toml.slice(0, start) + kept + toml.slice(start + body.length);
}

/** Drops a MystenLabs `MoveStdlib = { ... }` line from [dependencies]. A different package named MoveStdlib stays. */
export function dropImplicitStdlib(toml: string): string {
  return filterDependencyLines(toml, (code) => /^MoveStdlib\s*=/.test(code) && /MystenLabs\/sui/i.test(code) && code.includes('move-stdlib'));
}

/** Keep the text above ======= and drop the other side of each conflict. */
export function stripLockConflicts(lock: string): string {
  const out: string[] = [];
  let mode: 'keep' | 'drop' = 'keep';
  for (const line of lock.split(/\r?\n/)) {
    if (line.startsWith('<<<<<<<')) {
      mode = 'keep';
      continue;
    }
    if (mode === 'keep' && line.startsWith('=======')) {
      mode = 'drop';
      continue;
    }
    if (mode === 'drop' && line.startsWith('>>>>>>>')) {
      mode = 'keep';
      continue;
    }
    if (mode === 'drop') continue;
    out.push(line);
  }
  return out.join('\n');
}
