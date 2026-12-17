// SPDX-License-Identifier: GPL-3.0-only

import type { FileMap } from './types';

export type ChangeStatus = 'added' | 'modified' | 'deleted';

export interface FileChange {
  path: string;
  status: ChangeStatus;
  additions: number;
  deletions: number;
}

export const STATUS_LETTER: Record<ChangeStatus, string> = { added: 'A', modified: 'M', deleted: 'D' };
export const STATUS_LABEL: Record<ChangeStatus, string> = { added: 'Added', modified: 'Modified', deleted: 'Deleted' };

function splitLines(text: string): string[] {
  if (text === '') return [];
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** Added, modified and deleted files between a base snapshot and the current files, sorted by path. */
export function changedFiles(base: FileMap, current: FileMap): FileChange[] {
  const out: FileChange[] = [];
  const paths = new Set([...Object.keys(base), ...Object.keys(current)]);
  for (const path of paths) {
    const before = base[path];
    const after = current[path];
    if (before === after) continue;
    if (before === undefined) {
      out.push({ path, status: 'added', additions: splitLines(after).length, deletions: 0 });
    } else if (after === undefined) {
      out.push({ path, status: 'deleted', additions: 0, deletions: splitLines(before).length });
    } else {
      const stats = diffStats(before, after);
      out.push({ path, status: 'modified', ...stats });
    }
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

export function diffStats(before: string, after: string): { additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;
  for (const line of lineDiff(before, after)) {
    if (line.kind === 'add') additions += 1;
    else if (line.kind === 'del') deletions += 1;
  }
  return { additions, deletions };
}

export interface DiffLine {
  kind: 'same' | 'add' | 'del';
  text: string;
  /** 1-based line in the old file. */
  oldLine?: number;
  /** 1-based line in the new file. */
  newLine?: number;
}

/** Above this many cells the LCS table is skipped and the changed middle is shown as one replace. */
const MAX_LCS_CELLS = 4_000_000;

/** A line diff. Common head and tail are trimmed first, then an LCS fills the middle. */
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = splitLines(before);
  const b = splitLines(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;

  const out: DiffLine[] = [];
  for (let i = 0; i < head; i += 1) out.push({ kind: 'same', text: a[i], oldLine: i + 1, newLine: i + 1 });

  const midA = a.slice(head, a.length - tail);
  const midB = b.slice(head, b.length - tail);
  const n = midA.length;
  const m = midB.length;
  if (n * m > MAX_LCS_CELLS) {
    midA.forEach((text, i) => out.push({ kind: 'del', text, oldLine: head + i + 1 }));
    midB.forEach((text, j) => out.push({ kind: 'add', text, newLine: head + j + 1 }));
  } else if (n > 0 || m > 0) {
    // lengths[i][j] = LCS length of midA[i..] and midB[j..], stored flat.
    const width = m + 1;
    const lengths = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) {
        lengths[i * width + j] = midA[i] === midB[j]
          ? lengths[(i + 1) * width + j + 1] + 1
          : Math.max(lengths[(i + 1) * width + j], lengths[i * width + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && midA[i] === midB[j]) {
        out.push({ kind: 'same', text: midA[i], oldLine: head + i + 1, newLine: head + j + 1 });
        i += 1;
        j += 1;
      } else if (i < n && (j === m || lengths[(i + 1) * width + j] >= lengths[i * width + j + 1])) {
        // Deletions come before additions, like git.
        out.push({ kind: 'del', text: midA[i], oldLine: head + i + 1 });
        i += 1;
      } else {
        out.push({ kind: 'add', text: midB[j], newLine: head + j + 1 });
        j += 1;
      }
    }
  }

  for (let k = 0; k < tail; k += 1) {
    const oldIndex = a.length - tail + k;
    const newIndex = b.length - tail + k;
    out.push({ kind: 'same', text: a[oldIndex], oldLine: oldIndex + 1, newLine: newIndex + 1 });
  }
  return out;
}

export interface DiffHunk {
  lines: DiffLine[];
}

/** Groups a diff into hunks with `context` unchanged lines around each change. */
export function diffHunks(lines: DiffLine[], context = 3): DiffHunk[] {
  const keep = new Array<boolean>(lines.length).fill(false);
  lines.forEach((line, index) => {
    if (line.kind === 'same') return;
    for (let k = Math.max(0, index - context); k <= Math.min(lines.length - 1, index + context); k += 1) keep[k] = true;
  });
  const hunks: DiffHunk[] = [];
  let current: DiffLine[] | null = null;
  lines.forEach((line, index) => {
    if (!keep[index]) {
      current = null;
      return;
    }
    if (!current) {
      current = [];
      hunks.push({ lines: current });
    }
    current.push(line);
  });
  return hunks;
}

export interface PullMerge {
  files: FileMap;
  /** Paths changed both here and on GitHub. They hold conflict markers until you fix them. */
  conflicts: string[];
  /** Paths that took the GitHub version. */
  updated: string[];
}

export function conflictText(local: string | undefined, remote: string | undefined): string {
  const ensure = (text: string) => (text === '' || text.endsWith('\n') ? text : text + '\n');
  return '<<<<<<< yours\n' + ensure(local ?? '') + '=======\n' + ensure(remote ?? '') + '>>>>>>> github\n';
}

/**
 * Three-way merge of whole files. A file you did not touch takes the GitHub version. A file GitHub did not touch
 * keeps yours. A file both sides changed differently gets conflict markers.
 */
export function mergePull(base: FileMap, local: FileMap, remote: FileMap): PullMerge {
  const files: FileMap = {};
  const conflicts: string[] = [];
  const updated: string[] = [];
  const paths = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)]);
  for (const path of [...paths].sort()) {
    const b = base[path];
    const l = local[path];
    const r = remote[path];
    if (l === r) {
      if (l !== undefined) files[path] = l;
      continue;
    }
    if (l === b) {
      if (r !== undefined) files[path] = r;
      updated.push(path);
      continue;
    }
    if (r === b) {
      if (l !== undefined) files[path] = l;
      continue;
    }
    files[path] = conflictText(l, r);
    conflicts.push(path);
  }
  return { files, conflicts, updated };
}

/** The sha Git gives a blob with this text: sha1("blob <bytes>\0" + utf8). */
export async function gitBlobSha(text: string): Promise<string> {
  const body = new TextEncoder().encode(text);
  const header = new TextEncoder().encode('blob ' + body.length + '\0');
  const bytes = new Uint8Array(header.length + body.length);
  bytes.set(header, 0);
  bytes.set(body, header.length);
  const digest = await crypto.subtle.digest('SHA-1', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
