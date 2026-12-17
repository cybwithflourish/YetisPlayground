// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useMemo } from 'react';
import { diffHunks, lineDiff, STATUS_LABEL, STATUS_LETTER, type FileChange } from '@/lib/git-diff';

/** Inline line diff for one file: hunks with 3 lines of context, old and new line numbers. */
export default function DiffView({ change, before, after }: { change: FileChange; before: string; after: string }) {
  const hunks = useMemo(() => diffHunks(lineDiff(before, after), 3), [before, after]);
  return (
    <div className="overflow-hidden rounded-[12px] border" style={{ borderColor: 'var(--color-hairline)' }}>
      <div className="flex items-center gap-2 border-b px-3 py-2" style={{ borderColor: 'var(--color-hairline)', background: 'var(--color-surface-2)' }}>
        <span className="status-badge" data-status={change.status} aria-label={STATUS_LABEL[change.status]}>{STATUS_LETTER[change.status]}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-[12px]" title={change.path} style={{ color: 'var(--color-ink-strong)' }}>{change.path}</span>
        <span className="tnum text-[12px]" style={{ color: 'var(--status-added-ink)' }}>+{change.additions}</span>
        <span className="tnum text-[12px]" style={{ color: 'var(--status-deleted-ink)' }}>−{change.deletions}</span>
      </div>
      <div className="max-h-[60dvh] overflow-auto">
        {hunks.length === 0 ? (
          <p className="px-3 py-4 text-[13px]" style={{ color: 'var(--color-ink-subtle)' }}>
            {change.status === 'added' || change.status === 'deleted' ? 'The file is empty.' : 'Only whitespace at the end of the file changed.'}
          </p>
        ) : (
          <table className="diff-table" aria-label={'Changes in ' + change.path}>
            {hunks.map((hunk, index) => (
              <tbody key={index}>
                {index > 0 && (
                  <tr aria-hidden="true"><td colSpan={4} className="border-y py-0.5 text-center" style={{ borderColor: 'var(--color-hairline)', color: 'var(--color-ink-subtle)' }}>⋯</td></tr>
                )}
                {hunk.lines.map((line, row) => (
                  <tr key={row} data-kind={line.kind}>
                    <td className="num">{line.oldLine ?? ''}</td>
                    <td className="num">{line.newLine ?? ''}</td>
                    <td className="sign">{line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ' '}<span className="sr-only">{line.kind === 'add' ? 'added' : line.kind === 'del' ? 'removed' : ''}</span></td>
                    <td style={{ color: 'var(--color-ink)' }}>{line.text || ' '}</td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        )}
      </div>
    </div>
  );
}
