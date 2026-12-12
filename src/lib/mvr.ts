// SPDX-License-Identifier: GPL-3.0-only

import type { NetworkName } from './types';

export interface MvrDependency {
  name: string;
  mvr: string;
}

const MVR_DEPENDENCY = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*\{\s*r\.mvr\s*=\s*"(@[^"]+)"\s*\}\s*$/gm;

export function mvrDependencies(toml: string): MvrDependency[] {
  return [...toml.matchAll(MVR_DEPENDENCY)].map((match) => ({ name: match[1], mvr: match[2] }));
}

export function withMvrAddresses(toml: string, addresses: Record<string, string>): string {
  let next = toml;
  const pending: string[] = [];
  for (const [name, id] of Object.entries(addresses)) {
    const assigned = new RegExp(`^\\s*${name}\\s*=\\s*"(0x[0-9a-fA-F]+)"`, 'm');
    const current = next.match(assigned);
    if (current && !/^0x0+$/.test(current[1])) continue;
    if (current) {
      next = next.replace(assigned, `${name} = "${id}"`);
      continue;
    }
    pending.push(`${name} = "${id}"`);
  }
  if (pending.length === 0) return next;
  if (/^\[addresses\]\s*$/m.test(next)) {
    return next.replace(/^\[addresses\]\s*$/m, `[addresses]\n${pending.join('\n')}`);
  }
  return `${next.trimEnd()}\n\n[addresses]\n${pending.join('\n')}\n`;
}

export interface MvrGitSource {
  git: string;
  rev: string;
  subdir?: string;
}

export interface MvrPackage {
  address: string;
  /** Source repo the registry records for this network. The builder needs it to fetch the package. */
  source?: MvrGitSource;
}

interface MvrNameResponse {
  package_address?: string;
  git_info?: { repository_url?: string; path?: string; tag?: string } | null;
}

/** Reads the registry answer for one name. Pure so tests can cover it. */
export function mvrPackageFromResponse(name: string, body: MvrNameResponse): MvrPackage {
  if (!body.package_address?.startsWith('0x')) {
    throw new Error(`The registry has no package address for ${name}.`);
  }
  const git = body.git_info?.repository_url?.trim();
  const rev = body.git_info?.tag?.trim();
  if (!git || !rev) return { address: body.package_address };
  const subdir = (body.git_info?.path ?? '').trim().replace(/^\.?\/+|\/+$/g, '');
  return {
    address: body.package_address,
    source: subdir && subdir !== '.' ? { git, rev, subdir } : { git, rev },
  };
}

export async function resolveMvrPackage(network: NetworkName, name: string): Promise<MvrPackage> {
  const response = await fetch(`https://${network}.mvr.mystenlabs.com/v1/names/${name}`);
  if (!response.ok) {
    throw new Error(`Could not resolve ${name} on ${network} (${response.status}).`);
  }
  return mvrPackageFromResponse(name, await response.json() as MvrNameResponse);
}

export async function resolveMvrAddress(network: NetworkName, name: string): Promise<string> {
  return (await resolveMvrPackage(network, name)).address;
}

/**
 * The in-browser builder only fetches git and local dependencies. An `r.mvr` dependency fails
 * with "input_validation: Dependency '<name>' has unsupported source form". The sui CLI turns the
 * name into the git source the registry records, so this does the same in the manifest.
 */
export function withMvrGitSources(toml: string, sources: Record<string, MvrGitSource>): string {
  return toml.replace(MVR_DEPENDENCY, (line, name: string) => {
    const source = sources[name];
    if (!source) return line;
    const indent = line.match(/^\s*/)?.[0] ?? '';
    const parts = [`git = "${source.git}"`];
    if (source.subdir) parts.push(`subdir = "${source.subdir}"`);
    parts.push(`rev = "${source.rev}"`);
    return `${indent}${name} = { ${parts.join(', ')} }`;
  });
}
