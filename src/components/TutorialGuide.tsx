// SPDX-License-Identifier: GPL-3.0-only

'use client';

import type { FileMap } from '@/lib/types';
import { tutorials, type Tutorial, type TutorialAction } from '@/lib/tutorials';

const ACTION_LABEL: Record<TutorialAction, string> = {
  build: 'Build',
  test: 'Run tests',
  deploy: 'Deploy',
  interact: 'Open interact',
};

export default function TutorialGuide({
  tutorial,
  step,
  onStep,
  onApply,
  onAction,
  onStart,
  onClose,
  variant = 'dock',
}: {
  tutorial: Tutorial | null;
  step: number;
  onStep: (index: number) => void;
  onApply: (files: FileMap, file?: string) => void;
  onAction: (action: TutorialAction) => void;
  onStart: (id: string) => void;
  onClose: () => void;
  /** dock: beside the editor. float: slide-over on tablets. sheet: bottom sheet on phones. */
  variant?: 'dock' | 'float' | 'sheet';
}) {
  const total = tutorial?.steps.length ?? 0;
  const index = Math.min(step, Math.max(0, total - 1));
  const current = tutorial?.steps[index];
  return (
    <div className="guide-panel flex h-full min-h-0 min-w-0 flex-col text-[13px]" style={{ background: 'var(--color-surface)' }}>
      {variant === 'sheet' && (
        <div className="flex justify-center pt-2" aria-hidden="true">
          <span className="h-1 w-10 rounded-full" style={{ background: 'var(--color-hairline)' }} />
        </div>
      )}
      <div className="flex shrink-0 items-center gap-2 px-4 pb-2 pt-3">
        <span className="inline-flex h-6 items-center gap-1.5 rounded-full px-2 text-[11px] font-semibold uppercase tracking-wider" style={{ background: 'var(--color-surface-2)', color: 'var(--color-accent-soft)' }}>
          <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3.5h4a2 2 0 0 1 2 2v7.5a1.5 1.5 0 0 0-1.5-1.5h-4.5zM13.5 3.5h-4a2 2 0 0 0-2 2v7.5a1.5 1.5 0 0 1 1.5-1.5h4.5z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" /></svg>
          Guide
        </span>
        {tutorial && current && (
          <span className="min-w-0 truncate text-[12px]" style={{ color: 'var(--color-ink-subtle)' }}>{tutorial.title}</span>
        )}
        <button type="button" aria-label="Hide guide" title="Hide guide" onClick={onClose} className="ml-auto inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--color-surface-2)] md:h-8 md:w-8" style={{ color: 'var(--color-ink-subtle)' }}>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4 L12 12 M12 4 L4 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
        </button>
      </div>
      {tutorial && current && (
        <div className="shrink-0 px-4 pb-3">
          <div className="flex gap-1" role="progressbar" aria-valuemin={1} aria-valuemax={total} aria-valuenow={index + 1} aria-label={`Step ${index + 1} of ${total}`}>
            {tutorial.steps.map((item, position) => (
              <button
                key={item.title}
                type="button"
                title={item.title}
                aria-label={`Go to step ${position + 1}: ${item.title}`}
                onClick={() => onStep(position)}
                className="h-1.5 flex-1 rounded-full transition-colors"
                style={{ background: position <= index ? 'var(--color-accent)' : 'var(--color-hairline)' }}
              />
            ))}
          </div>
          <p className="mt-2 text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--color-ink-subtle)' }}>Step {index + 1} of {total}</p>
        </div>
      )}
      <div className="guide-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pb-4">
        {!tutorial || !current ? (
          <div className="flex flex-col gap-2">
            <p style={{ color: 'var(--color-ink)' }}>Pick a tutorial. It opens as its own project, with the steps beside the editor.</p>
            {tutorials.map((item) => (
              <button key={item.id} type="button" onClick={() => onStart(item.id)} className="rounded-xl border px-3 py-3 text-left transition-colors hover:bg-[var(--color-surface-2)]" style={{ borderColor: 'var(--color-hairline)' }}>
                <span className="block text-[15px]" style={{ color: 'var(--color-ink-strong)' }}>{item.title}</span>
                <span className="mt-1 block" style={{ color: 'var(--color-ink-subtle)' }}>{item.summary}</span>
              </button>
            ))}
          </div>
        ) : (
          <>
            <h2 className="display text-[22px] leading-tight sm:text-[24px]">{current.title}</h2>
            <p className="mt-3 max-w-prose leading-relaxed" style={{ color: 'var(--color-ink)' }}>{current.body}</p>
            {current.snippet && (
              <details className="group mt-4 overflow-hidden rounded-xl border" style={{ borderColor: 'var(--color-hairline)' }} open={variant !== 'sheet'}>
                <summary className="flex cursor-pointer select-none items-center justify-between px-3 py-2 text-[12px] font-medium" style={{ background: 'var(--color-surface-2)', color: 'var(--color-ink-subtle)' }}>
                  <span className="truncate" style={{ fontFamily: 'var(--font-mono)' }}>{current.file ?? 'snippet'}</span>
                  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-90"><path d="M4 2.2 L8 6 L4 9.8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </summary>
                <pre className="max-h-[40vh] overflow-auto p-3 text-[11.5px] leading-[1.55]" style={{ fontFamily: 'var(--font-mono)', color: 'var(--color-ink)' }}>{current.snippet}</pre>
              </details>
            )}
            {(current.files || current.action) && (
              <div className="mt-4 flex flex-wrap gap-2">
                {current.files && (
                  <button type="button" onClick={() => onApply(current.files ?? {}, current.file)} className="h-10 rounded-full px-3.5 font-semibold md:h-9" style={{ background: 'var(--color-ink-strong)', color: 'var(--color-canvas)' }}>
                    Apply checkpoint
                  </button>
                )}
                {current.action && (
                  <button type="button" onClick={() => onAction(current.action as TutorialAction)} className="h-10 rounded-full px-3.5 font-semibold md:h-9" style={{ background: 'var(--color-accent)', color: 'var(--color-accent-ink)' }}>
                    {ACTION_LABEL[current.action]}
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
      {tutorial && current && (
        <div className="flex shrink-0 items-center gap-2 border-t px-4 py-3" style={{ borderColor: 'var(--color-hairline)' }}>
          <button type="button" disabled={index === 0} onClick={() => onStep(index - 1)} className="h-10 flex-1 rounded-full px-3 disabled:opacity-40 md:h-9" style={{ background: 'var(--color-surface-2)', color: 'var(--color-ink-strong)' }}>Back</button>
          <button type="button" disabled={index >= total - 1} onClick={() => onStep(index + 1)} className="h-10 flex-1 rounded-full px-3 font-semibold disabled:opacity-40 md:h-9" style={{ background: 'var(--color-surface-2)', color: 'var(--color-ink-strong)' }}>Next</button>
        </div>
      )}
    </div>
  );
}
