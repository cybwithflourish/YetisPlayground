// SPDX-License-Identifier: GPL-3.0-only

/** Accept a PEM, a PEM whose newlines were escaped as `\n`, or a base64-encoded PEM. */
export function normalizePem(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  let value = raw.trim();
  if (!value) return undefined;
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1).trim();
  }
  value = value.replace(/\\n/g, '\n').trim();
  if (value.includes('BEGIN CERTIFICATE')) {
    return value.endsWith('\n') ? value : `${value}\n`;
  }
  const compact = value.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/=]+$/.test(compact)) return undefined;
  const decoded = Buffer.from(compact, 'base64').toString('utf8').trim();
  if (!decoded.includes('BEGIN CERTIFICATE')) return undefined;
  return decoded.endsWith('\n') ? decoded : `${decoded}\n`;
}
