// SPDX-License-Identifier: GPL-3.0-only

import type { FileMap } from './types';

type Writable = { write(data: string): Promise<void>; close(): Promise<void> };
type DirHandle = {
  getDirectoryHandle(name: string, options: { create: boolean }): Promise<DirHandle>;
  getFileHandle(name: string, options: { create: boolean }): Promise<{ createWritable(): Promise<Writable> }>;
};

function picker(): ((options: { mode: 'readwrite'; id: string }) => Promise<DirHandle>) | undefined {
  const candidate = (window as Window & { showDirectoryPicker?: (options: { mode: 'readwrite'; id: string }) => Promise<DirHandle> }).showDirectoryPicker;
  return typeof candidate === 'function' ? candidate.bind(window) : undefined;
}

/** Write the package into a folder the user picks, or download a zip when that picker is missing. */
export async function savePackageToDisk(name: string, files: FileMap, folders: readonly string[] = []): Promise<string> {
  const choose = picker();
  if (choose) {
    let root: DirHandle;
    try {
      root = await choose({ mode: 'readwrite', id: 'yeti-playground-package' });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'Save cancelled.';
      throw error;
    }
    for (const folder of folders) {
      let dir = root;
      for (const part of folder.split('/').filter(Boolean)) dir = await dir.getDirectoryHandle(part, { create: true });
    }
    for (const [filePath, content] of Object.entries(files)) {
      const parts = filePath.split('/').filter(Boolean);
      let dir = root;
      for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part, { create: true });
      const handle = await dir.getFileHandle(parts[parts.length - 1] ?? filePath, { create: true });
      const writable = await handle.createWritable();
      await writable.write(content);
      await writable.close();
    }
    return `Saved ${Object.keys(files).length} files into the folder you picked.`;
  }

  const blob = zipTextFiles(files, folders);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name.replace(/[^\w.-]+/g, '_') || 'package'}.zip`;
  link.click();
  URL.revokeObjectURL(url);
  return `Downloaded ${link.download}.`;
}

export function zipTextFiles(files: FileMap, folders: readonly string[] = []): Blob {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  const entries: { name: string; data: Uint8Array }[] = [
    ...folders.map((folder) => ({ name: folder.endsWith('/') ? folder : `${folder}/`, data: new Uint8Array() })),
    ...Object.entries(files).map(([filePath, content]) => ({ name: filePath, data: encoder.encode(content) })),
  ];
  for (const { name, data } of entries) {
    const nameBytes = encoder.encode(name);
    const checksum = crc32(data);
    const local = new Uint8Array(30 + nameBytes.length);
    const view = new DataView(local.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 0x0800, true);
    view.setUint32(14, checksum, true);
    view.setUint32(18, data.length, true);
    view.setUint32(22, data.length, true);
    view.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    locals.push(local, data);

    const central = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, data.length, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centrals.push(central);
    offset += local.length + data.length;
  }

  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  const parts = [...locals, ...centrals, end];
  return new Blob(parts.map((part) => part.buffer.slice(part.byteOffset, part.byteOffset + part.byteLength) as ArrayBuffer), { type: 'application/zip' });
}

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
