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

export async function resolveMvrAddress(network: NetworkName, name: string): Promise<string> {
  const response = await fetch(`https://${network}.mvr.mystenlabs.com/v1/names/${name}`);
  if (!response.ok) {
    throw new Error(`Could not resolve ${name} on ${network} (${response.status}).`);
  }
  const body = await response.json() as { package_address?: string };
  if (!body.package_address?.startsWith('0x')) {
    throw new Error(`The registry has no package address for ${name}.`);
  }
  return body.package_address;
}
