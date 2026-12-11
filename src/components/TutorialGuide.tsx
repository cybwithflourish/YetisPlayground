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
}: {
  tutorial: Tutorial | null;
  step: number;
  onStep: (index: number) => void;
  onApply: (files: FileMap, file?: string) => void;
  onAction: (action: TutorialAction) => void;
  onStart: (id: string) => void;
  onClose: () => void;
}) {
  const current = tutorial?.steps[Math.min(step, (tutorial?.steps.length ?? 1) - 1)];
  return (
    <div className="flex h-full min-h-0 flex-col text-[13px]" style={{ background: 'var(--color-surface)' }}>
      <div className="flex items-center justify-between px-3 py-3">
        <p className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--color-ink-subtle)' }}>Guide</p>
        <button type="button" aria-label="Hide guide" title="Hide guide" onClick={onClose} className="h-11 w-11 rounded-md md:h-7 md:w-7" style={{ color: 'var(--color-ink-subtle)' }}>×</button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-3 pb-4">
        {!tutorial || !current ? (
          <div className="flex flex-col gap-2">
            <p style={{ color: 'var(--color-ink)' }}>Pick a tutorial. It opens as its own project, with the steps beside the editor.</p>
            {tutorials.map((item) => (
              <button key={item.id} type="button" onClick={() => onStart(item.id)} className="rounded-xl border px-3 py-3 text-left" style={{ borderColor: 'var(--color-hairline)' }}>
                <span className="block text-[15px]" style={{ color: 'var(--color-ink-strong)' }}>{item.title}</span>
                <span className="mt-1 block" style={{ color: 'var(--color-ink-subtle)' }}>{item.summary}</span>
              </button>
            ))}
          </div>
        ) : (
          <>
            <p className="text-[12px]" style={{ color: 'var(--color-accent)' }}>{tutorial.title} · {step + 1} / {tutorial.steps.length}</p>
            <h2 className="display mt-2 text-[28px]">{current.title}</h2>
            <p className="mt-3 leading-relaxed" style={{ color: 'var(--color-ink)' }}>{current.body}</p>
            {current.snippet && (
              <pre className="mt-3 overflow-auto rounded-xl p-3 text-[12px]" style={{ background: 'var(--color-surface-2)', fontFamily: 'var(--font-mono)' }}>{current.snippet}</pre>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {current.files && (
                <button type="button" onClick={() => onApply(current.files ?? {}, current.file)} className="h-11 rounded-full px-3 font-semibold md:h-9" style={{ background: 'var(--color-ink-strong)', color: 'var(--color-canvas)' }}>
                  Apply checkpoint
                </button>
              )}
              {current.action && (
                <button type="button" onClick={() => onAction(current.action as TutorialAction)} className="h-11 rounded-full px-3 font-semibold md:h-9" style={{ background: 'var(--color-accent)', color: 'var(--color-accent-ink)' }}>
                  {ACTION_LABEL[current.action]}
                </button>
              )}
            </div>
            <div className="mt-4 flex gap-2">
              <button type="button" disabled={step === 0} onClick={() => onStep(step - 1)} className="h-11 rounded-full px-3 disabled:opacity-40 md:h-9" style={{ background: 'var(--color-surface-2)' }}>Back</button>
              <button type="button" disabled={step >= tutorial.steps.length - 1} onClick={() => onStep(step + 1)} className="h-11 rounded-full px-3 disabled:opacity-40 md:h-9" style={{ background: 'var(--color-surface-2)' }}>Next</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
