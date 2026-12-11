// SPDX-License-Identifier: GPL-3.0-only

import { prepareBuildFiles } from './compiler';
import type { FileMap, NetworkName, ProjectOrigin } from './types';
import { rootGitFromOrigin } from './packages';

let ready = false;

export interface MoveTestRun {
  passed: boolean;
  output: string;
  notes: string[];
}

/** Runs `#[test]` functions with the full Move builder. A failure is the runner's own output. */
export async function runMoveTests(
  files: FileMap,
  options?: { network?: NetworkName; origin?: ProjectOrigin },
): Promise<MoveTestRun | { error: string; notes: string[] }> {
  const network = options?.network ?? 'testnet';
  const prepared = await prepareBuildFiles(files, { network });
  try {
    const { initMovePackageBuilder, testMovePackage } = await import('@zktx.io/sui-move-builder/full');
    if (!ready) {
      await initMovePackageBuilder();
      ready = true;
    }
    const result = await testMovePackage({
      files: prepared.files,
      network,
      rootGit: rootGitFromOrigin(options?.origin),
    });
    if ('error' in result) {
      const message = result.category ? `${result.category}: ${result.error}` : result.error;
      return { error: message, notes: prepared.notes };
    }
    return { passed: result.passed, output: result.output, notes: prepared.notes };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { error: message, notes: prepared.notes };
  }
}
