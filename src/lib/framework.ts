// SPDX-License-Identifier: GPL-3.0-only

import type { FileMap, NetworkName } from './types';

const FRAMEWORK_GIT = 'https://github.com/MystenLabs/sui.git';

const FRAMEWORK_PACKAGES = [
  { name: 'Sui', subdir: 'crates/sui-framework/packages/sui-framework' },
  { name: 'MoveStdlib', subdir: 'crates/sui-framework/packages/move-stdlib' },
] as const;

/**
 * The sui CLI adds Sui and MoveStdlib even when Move.toml leaves [dependencies] empty
 * and records them only in Move.lock. This compiler links a library only when the
 * manifest names it, so those packages fail with "address 'sui' is not assigned".
 * Writing the two git deps gives the resolver a name to attach, and a lockfile pin
 * still supplies the bytes when that pin can be fetched.
 */
export function ensureFramework(files: FileMap, network: NetworkName): { files: FileMap; notes: string[] } {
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

  if (declaresFramework(toml)) return { files: next, notes };

  const rev = `framework/${network}`;
  const lines = FRAMEWORK_PACKAGES.map(
    (pkg) => `${pkg.name} = { git = "${FRAMEWORK_GIT}", subdir = "${pkg.subdir}", rev = "${rev}" }`,
  );
  notes.push('Attached Sui and MoveStdlib so this package can use the framework.');
  return { files: { ...next, 'Move.toml': withDependencies(toml, lines) }, notes };
}

function declaresFramework(toml: string): boolean {
  return dependencySection(toml)
    .split('\n')
    .some((line) => {
      const code = line.replace(/#.*$/, '').trim();
      return /^(Sui|MoveStdlib)\s*=/.test(code) || code.includes('sui-framework');
    });
}

function dependencySection(toml: string): string {
  const match = toml.match(/(?:^|\n)\[dependencies\][ \t]*\r?\n([\s\S]*?)(?=\n\[|$)/);
  return match?.[1] ?? '';
}

function withDependencies(toml: string, lines: string[]): string {
  const block = lines.join('\n');
  if (/(?:^|\n)\[dependencies\][ \t]*\r?\n/.test(toml)) {
    return toml.replace(/(^|\n)\[dependencies\][ \t]*\r?\n/, `$1[dependencies]\n${block}\n`);
  }
  return `${toml.trimEnd()}\n\n[dependencies]\n${block}\n`;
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
