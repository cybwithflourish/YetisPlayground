// SPDX-License-Identifier: GPL-3.0-only

import { ensureFramework, pinFrameworkRev } from './framework';
import { mvrDependencies, resolveMvrAddress, withMvrAddresses } from './mvr';
import { filesForNetwork, normalizeDependencyId, rootGitFromOrigin } from './packages';
import type { CompileResult, FileMap, NetworkName, ProjectOrigin } from './types';

let initialized = false;

export async function prepareBuildFiles(
  files: FileMap,
  options?: { network?: NetworkName },
): Promise<{ files: FileMap; notes: string[] }> {
  const network = options?.network ?? 'testnet';
  const prepared = filesForNetwork(files, network);
  const framework = ensureFramework(prepared.files, network);
  const pinned = pinFrameworkRev(framework.files, network);
  const resolved = await assignExternalAddresses(pinned.files, network);
  return {
    files: resolved.files,
    notes: [
      prepared.rewritten ? `Framework rev set to framework/${network} for this build` : '',
      ...framework.notes,
      ...pinned.notes,
      ...resolved.notes,
    ].filter(Boolean),
  };
}

export async function compilePackage(
  files: FileMap,
  options?: { network?: NetworkName; origin?: ProjectOrigin; intent?: 'publish' | 'upgrade'; packageId?: string },
): Promise<CompileResult> {
  const network = options?.network ?? 'testnet';
  try {
    const { initMovePackageBuilder, prepareMovePackagePublish, prepareMovePackageUpgrade } = await import('@zktx.io/sui-move-builder');

    if (!initialized) {
      await initMovePackageBuilder();
      initialized = true;
    }

    const prepared = await prepareBuildFiles(files, { network });
    const shared = {
      files: prepared.files,
      network,
      rootGit: rootGitFromOrigin(options?.origin),
    };
    const result = options?.intent === 'upgrade'
      ? await prepareMovePackageUpgrade({ ...shared, packageId: options.packageId })
      : await prepareMovePackagePublish(shared);

    if ('error' in result) {
      const message = result.category ? `${result.category}: ${result.error}` : result.error;
      return {
        success: false,
        diagnostics: [...prepared.notes, message].filter(Boolean),
        error: message,
      };
    }

    const digest = result.digest.map((byte) => byte.toString(16).padStart(2, '0')).join('');
    return {
      success: true,
      diagnostics: [
        options?.intent === 'upgrade' ? 'Upgrade build successful' : 'Build successful',
        `Compiled ${result.modules.length} module(s) for ${network}`,
        ...prepared.notes,
        result.warnings ?? '',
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
