// SPDX-License-Identifier: GPL-3.0-only

/** Turn a typed name into a project path, or reject a path that leaves the project. */
export function cleanFilePath(raw: string): string | null {
  const trimmed = raw.trim().replaceAll('\\', '/').replace(/^\/+/, '').replace(/\/+$/, '');
  if (!trimmed) return null;
  const parts = trimmed.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) return null;
  return parts.join('/');
}

export function fileName(path: string): string {
  return path.split('/').pop() ?? path;
}

export function parentPath(path: string): string {
  const index = path.lastIndexOf('/');
  return index >= 0 ? path.slice(0, index) : '';
}

export function joinPath(folder: string, name: string): string {
  return folder ? `${folder}/${name}` : name;
}

export function isFolderPath(files: Record<string, string>, folders: readonly string[], path: string): boolean {
  if (files[path] !== undefined) return false;
  return folders.includes(path) || Object.keys(files).some((file) => file.startsWith(`${path}/`));
}

export function duplicatePath(files: Record<string, string>, path: string): string | null {
  if (files[path] === undefined) return null;
  const dir = parentPath(path);
  const base = fileName(path);
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const ext = dot > 0 ? base.slice(dot) : '';
  for (let copy = 1; copy < 100; copy += 1) {
    const name = `${stem}_copy${copy === 1 ? '' : `_${copy}`}${ext}`;
    const next = joinPath(dir, name);
    if (files[next] === undefined) return next;
  }
  return null;
}

export function movedPath(from: string, folder: string): string {
  return joinPath(folder, fileName(from));
}

/** Rename one file, or a folder and everything inside it. */
export function renameTree(
  files: Record<string, string>,
  folders: readonly string[],
  from: string,
  rawTo: string,
): { files: Record<string, string>; folders: string[]; renames: Map<string, string> } | string {
  const to = cleanFilePath(rawTo);
  if (!to) return 'Use a name like sources/coin.move.';
  if (to === from) return { files: { ...files }, folders: [...folders], renames: new Map() };
  const folder = isFolderPath(files, folders, from);
  if (!folder && files[from] === undefined) return 'That file is not in the project.';
  if (folder && (to === from || to.startsWith(`${from}/`))) return 'A folder cannot move inside itself.';
  if (folder && files[to] !== undefined) return 'A file already uses that name.';

  const renames = new Map<string, string>();
  if (folder) {
    for (const file of Object.keys(files)) {
      if (file === from || file.startsWith(`${from}/`)) renames.set(file, `${to}${file.slice(from.length)}`);
    }
  } else {
    renames.set(from, to);
  }
  for (const next of renames.values()) {
    const taken = (files[next] !== undefined && !renames.has(next)) || isFolderPath(files, folders, next);
    if (taken) return 'That name is already in the project.';
  }

  const nextFiles: Record<string, string> = {};
  for (const [file, content] of Object.entries(files)) nextFiles[renames.get(file) ?? file] = content;
  const nextFolders = new Set(folders.map((item) => {
    if (item === from || item.startsWith(`${from}/`)) return `${to}${item.slice(from.length)}`;
    return item;
  }));
  if (folder) nextFolders.add(to);
  return { files: nextFiles, folders: [...nextFolders], renames };
}

export function addFolder(folders: readonly string[], files: Record<string, string>, raw: string): { folders: string[] } | string {
  const path = cleanFilePath(raw);
  if (!path) return 'Use a folder name like sources.';
  if (files[path] !== undefined) return 'A file already uses that name.';
  if (isFolderPath(files, folders, path)) return 'That folder is already in the project.';
  return { folders: [...folders, path] };
}

export function deleteFolder(
  files: Record<string, string>,
  folders: readonly string[],
  path: string,
): { files: Record<string, string>; folders: string[]; removed: string[] } {
  const removed = Object.keys(files).filter((file) => file === path || file.startsWith(`${path}/`));
  const nextFiles = { ...files };
  for (const file of removed) delete nextFiles[file];
  const nextFolders = folders.filter((folder) => folder !== path && !folder.startsWith(`${path}/`));
  return { files: nextFiles, folders: nextFolders, removed };
}
