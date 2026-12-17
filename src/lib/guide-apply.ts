// SPDX-License-Identifier: GPL-3.0-only

import { preferredSourceFile } from './editor-layout';
import type { FileMap } from './types';

export interface GuideApplyPlan {
  /** The project files after applying. Same object as the input when nothing changed. */
  files: FileMap;
  /** Paths whose content actually changed. */
  changed: string[];
  /** File to open in the editor afterwards. */
  open: string | null;
  /** Short confirmation shown to the learner. */
  message: string;
}

/** What Apply checkpoint / Apply solution does to a project. Pure, so it is unit tested. */
export function planGuideApply(current: FileMap, partial: FileMap, file?: string, label: 'checkpoint' | 'solution' = 'checkpoint'): GuideApplyPlan {
  const paths = Object.keys(partial);
  const changed = paths.filter((path) => current[path] !== partial[path]);
  const files = changed.length > 0 ? { ...current, ...partial } : current;
  const open = file && partial[file] !== undefined ? file : paths.length > 0 ? preferredSourceFile(paths) || paths[0] : null;
  const message = paths.length === 0
    ? 'This step has no files to apply.'
    : changed.length > 0
      ? 'Applied ' + label + ': updated ' + changed.join(', ') + '.'
      : 'Already up to date: ' + paths.join(', ') + (paths.length === 1 ? ' matches' : ' match') + ' this ' + label + '.';
  return { files, changed, open, message };
}
