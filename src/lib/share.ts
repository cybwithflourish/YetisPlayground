// SPDX-License-Identifier: GPL-3.0-only

import type { FileMap } from './types';

export interface SharePayload {
  v: 1;
  name: string;
  files: FileMap;
  folders: string[];
}

const MAX_JSON = 1_500_000;

export async function encodeShare(input: { name: string; files: FileMap; folders?: string[] }): Promise<string> {
  const payload: SharePayload = {
    v: 1,
    name: input.name.trim() || 'Shared package',
    files: input.files,
    folders: input.folders ?? [],
  };
  const json = JSON.stringify(payload);
  if (json.length > MAX_JSON) {
    throw new Error('This project is too large to share in a link. Save it as a zip instead.');
  }
  const bytes = await deflate(new TextEncoder().encode(json));
  return base64url(bytes);
}

export async function decodeShare(token: string): Promise<SharePayload> {
  const trimmed = token.trim().replace(/^#/, '');
  if (!trimmed) throw new Error('This share link is empty.');
  let bytes: Uint8Array;
  try {
    bytes = base64urlDecode(trimmed);
  } catch {
    throw new Error('This share link is damaged.');
  }
  let json: string;
  try {
    json = new TextDecoder().decode(await inflate(bytes));
  } catch {
    throw new Error('This share link is damaged.');
  }
  return parseShare(json);
}

export function parseShare(json: string): SharePayload {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw new Error('This share link is damaged.');
  }
  if (!value || typeof value !== 'object') throw new Error('This share link is damaged.');
  const record = value as { v?: unknown; name?: unknown; files?: unknown; folders?: unknown };
  if (record.v !== 1 || typeof record.name !== 'string' || !record.name.trim()) {
    throw new Error('This share link is from a different version of the playground.');
  }
  if (!record.files || typeof record.files !== 'object' || Array.isArray(record.files)) {
    throw new Error('This share link has no package files.');
  }
  const files: FileMap = {};
  for (const [filePath, content] of Object.entries(record.files)) {
    if (!filePath || filePath.includes('..') || filePath.startsWith('/') || typeof content !== 'string') {
      throw new Error('This share link has a file the playground will not open.');
    }
    files[filePath] = content;
  }
  if (!files['Move.toml']) throw new Error('This share link has no Move.toml.');
  const folders = Array.isArray(record.folders)
    ? record.folders.filter((folder): folder is string => typeof folder === 'string' && !folder.includes('..'))
    : [];
  return { v: 1, name: record.name.trim(), files, folders };
}

export function sharePath(token: string): string {
  return `/share#${token}`;
}

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([Uint8Array.from(bytes)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([Uint8Array.from(bytes)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function base64urlDecode(token: string): Uint8Array {
  const padded = token.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(token.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
