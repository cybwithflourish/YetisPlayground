// SPDX-License-Identifier: GPL-3.0-only

import { failureMessage, prepareBuildFiles, withFrameworkRetry } from './compiler';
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
    const rootGit = rootGitFromOrigin(options?.origin);
    const attempt = await withFrameworkRetry(prepared.files, (input) => testMovePackage({ files: input, network, rootGit }));
    const notes = [...prepared.notes, ...attempt.notes];
    const result = attempt.result;
    if ('error' in result) return { error: failureMessage(result), notes };
    return { passed: result.passed, output: result.output, notes };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { error: message, notes: prepared.notes };
  }
}
