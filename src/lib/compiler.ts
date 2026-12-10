// SPDX-License-Identifier: GPL-3.0-only

import { ensureFramework } from './framework';
import { mvrDependencies, resolveMvrAddress, withMvrAddresses } from './mvr';
import { filesForNetwork, normalizeDependencyId, rootGitFromOrigin } from './packages';
import type { CompileResult, FileMap, NetworkName, ProjectOrigin } from './types';

let initialized = false;

export async function compilePackage(
  files: FileMap,
  options?: { network?: NetworkName; origin?: ProjectOrigin },
): Promise<CompileResult> {
  const network = options?.network ?? 'testnet';
  try {
    const { initMoveCompiler, buildMovePackage } = await import('@zktx.io/sui-move-builder');

    if (!initialized) {
      await initMoveCompiler();
      initialized = true;
    }

    const prepared = filesForNetwork(files, network);
    const framework = ensureFramework(prepared.files, network);
    const resolved = await assignExternalAddresses(framework.files, network);
    const result = await buildMovePackage({
      files: resolved.files,
      network,
      rootGit: rootGitFromOrigin(options?.origin),
    });

    if ('error' in result) {
      return {
        success: false,
        diagnostics: [...framework.notes, ...resolved.notes, result.error].filter(Boolean),
        error: result.error,
      };
    }

    const digest = result.digest.map((byte) => byte.toString(16).padStart(2, '0')).join('');
    return {
      success: true,
      diagnostics: [
        'Build successful',
        `Compiled ${result.modules.length} module(s) for ${network}`,
        prepared.rewritten ? `Framework rev set to framework/${network} for this build` : '',
        ...framework.notes,
        ...resolved.notes,
        digest ? `Digest ${digest}` : '',
      ].filter(Boolean),
      modules: result.modules,
      dependencies: result.dependencies.map(normalizeDependencyId),
      digest,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      diagnostics: [message],
      error: message,
    };
  }
}

async function assignExternalAddresses(files: FileMap, network: NetworkName): Promise<{ files: FileMap; notes: string[] }> {
  const toml = files['Move.toml'];
  if (!toml) return { files, notes: [] };
  const dependencies = mvrDependencies(toml);
  if (dependencies.length === 0) return { files, notes: [] };

  const addresses: Record<string, string> = {};
  const notes: string[] = [];
  for (const dependency of dependencies) {
    try {
      addresses[dependency.name] = await resolveMvrAddress(network, dependency.mvr);
      notes.push(`Resolved ${dependency.mvr} to ${addresses[dependency.name]}`);
    } catch (err) {
      notes.push(err instanceof Error ? err.message : `Could not resolve ${dependency.mvr}.`);
    }
  }
  if (Object.keys(addresses).length === 0) return { files, notes };
  return { files: { ...files, 'Move.toml': withMvrAddresses(toml, addresses) }, notes };
}
