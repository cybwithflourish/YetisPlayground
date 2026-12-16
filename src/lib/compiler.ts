// SPDX-License-Identifier: GPL-3.0-only

import { moveOnlyFiles } from './fullstack';
import { ensureFramework, isImplicitFrameworkError, pinFrameworkRev, withImplicitFramework } from './framework';
import { mvrDependencies, resolveMvrPackage, withMvrAddresses, withMvrGitSources, type MvrGitSource } from './mvr';
import { filesForNetwork, normalizeDependencyId, rootGitFromOrigin } from './packages';
import type { CompileResult, FileMap, NetworkName, ProjectOrigin } from './types';

let initialized = false;

export async function prepareBuildFiles(
  files: FileMap,
  options?: { network?: NetworkName },
): Promise<{ files: FileMap; notes: string[] }> {
  const network = options?.network ?? 'testnet';
  // Frontend, API route and TS test files never go to the Move compiler.
  const prepared = filesForNetwork(moveOnlyFiles(files), network);
  const framework = ensureFramework(prepared.files);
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

type BuilderOutcome<T> = T | { error: string; category?: string };

interface BuildOutput {
  modules: string[];
  dependencies: string[];
  digest: number[];
  warnings?: string;
}

/**
 * Runs one builder call. When the builder rejects a named framework because a dependency uses the
 * implicit one, it runs again with the framework left implicit. Exported for tests.
 */
export async function withFrameworkRetry<T extends object>(
  files: FileMap,
  run: (files: FileMap) => Promise<BuilderOutcome<T>>,
): Promise<{ result: BuilderOutcome<T>; notes: string[] }> {
  const first = await run(files);
  if (!('error' in first) || !isImplicitFrameworkError(first.error)) return { result: first, notes: [] };
  const implicit = withImplicitFramework(files);
  if (implicit.notes.length === 0) return { result: first, notes: [] };
  return { result: await run(implicit.files), notes: implicit.notes };
}

const ALREADY_PUBLISHED = /^Package '([^']+)' is already published for (\w+)/;

export function failureMessage(result: { error: string; category?: string }): string {
  return result.category ? `${result.category}: ${result.error}` : result.error;
}

export async function compilePackage(
  files: FileMap,
  options?: { network?: NetworkName; origin?: ProjectOrigin; intent?: 'publish' | 'upgrade'; packageId?: string },
): Promise<CompileResult> {
  const network = options?.network ?? 'testnet';
  try {
    const { initMovePackageBuilder, dumpMovePackage, prepareMovePackagePublish, prepareMovePackageUpgrade } = await import('@zktx.io/sui-move-builder');

    if (!initialized) {
      await initMovePackageBuilder();
      initialized = true;
    }

    const prepared = await prepareBuildFiles(files, { network });
    const rootGit = rootGitFromOrigin(options?.origin);
    const notes = [...prepared.notes];
    const build = (input: FileMap): Promise<BuilderOutcome<BuildOutput>> => options?.intent === 'upgrade'
      ? prepareMovePackageUpgrade({ files: input, network, rootGit, packageId: options.packageId })
      : prepareMovePackagePublish({ files: input, network, rootGit });
    const attempt = await withFrameworkRetry(prepared.files, build);
    notes.push(...attempt.notes);
    let result = attempt.result;

    // A package whose Published.toml / Move.lock already lists this network is valid code. Build it
    // anyway so the editor shows real compiler output; Upgrade in Interact moves the existing one.
    if ('error' in result && options?.intent !== 'upgrade') {
      const published = result.error.match(ALREADY_PUBLISHED);
      if (published) {
        const retry = await withFrameworkRetry<BuildOutput>(prepared.files, (input) => dumpMovePackage({ files: input, network, rootGit }));
        notes.push(...retry.notes);
        if (!('error' in retry.result)) {
          notes.push(`${published[1]} is already published on ${published[2]} (Published.toml or Move.lock). Deploy publishes this build as a new package; use Upgrade in Interact to upgrade the existing one.`);
        }
        result = retry.result;
      }
    }

    if ('error' in result) {
      const message = failureMessage(result);
      return {
        success: false,
        diagnostics: [...notes, message].filter(Boolean),
        error: message,
      };
    }

    const digest = result.digest.map((byte) => byte.toString(16).padStart(2, '0')).join('');
    return {
      success: true,
      diagnostics: [
        options?.intent === 'upgrade' ? 'Upgrade build successful' : 'Build successful',
        `Compiled ${result.modules.length} module(s) for ${network}`,
        ...notes,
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

  const sources: Record<string, MvrGitSource> = {};
  const addresses: Record<string, string> = {};
  const notes: string[] = [];
  for (const dependency of dependencies) {
    try {
      const pkg = await resolveMvrPackage(network, dependency.mvr);
      if (pkg.source) {
        sources[dependency.name] = pkg.source;
        const where = pkg.source.subdir ? `${pkg.source.git}/${pkg.source.subdir}` : pkg.source.git;
        notes.push(`Resolved ${dependency.mvr} to ${pkg.address} (source ${where} @ ${pkg.source.rev})`);
      } else {
        addresses[dependency.name] = pkg.address;
        notes.push(`Resolved ${dependency.mvr} to ${pkg.address}, but the registry lists no source repo, so the compiler cannot fetch it.`);
      }
    } catch (err) {
      notes.push(err instanceof Error ? err.message : `Could not resolve ${dependency.mvr}.`);
    }
  }
  let next = toml;
  if (Object.keys(sources).length > 0) next = withMvrGitSources(next, sources);
  if (Object.keys(addresses).length > 0) next = withMvrAddresses(next, addresses);
  if (next === toml) return { files, notes };
  return { files: { ...files, 'Move.toml': next }, notes };
}
