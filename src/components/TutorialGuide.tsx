// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { Fragment, useState, type ReactNode } from 'react';
import type { FileMap } from '@/lib/types';
import { GUIDE_CATEGORIES, tutorials, type Tutorial, type TutorialAction } from '@/lib/tutorials';

const ACTION_LABEL: Record<TutorialAction, string> = {
  build: 'Build',
  test: 'Run tests',
  deploy: 'Deploy',
  interact: 'Open Interact',
};

export type GuideCheck = { status: 'idle' } | { status: 'running' } | { status: 'passed' | 'failed'; detail: string };

const CATEGORY_LABEL = Object.fromEntries(GUIDE_CATEGORIES.map((item) => [item.id, item.label])) as Record<Tutorial['category'], string>;

/** Renders `code` spans as inline code. Everything else stays plain text. */
export function richText(text: string): ReactNode {
  const parts = text.split(/`([^`]+)`/g);
  return parts.map((part, index) => (index % 2 === 1
    ? <code key={index} className="inline-code">{part}</code>
    : <Fragment key={index}>{part}</Fragment>));
}

export function guideMeta(tutorial: Tutorial): string {
  return [tutorial.level, tutorial.minutes + ' min', CATEGORY_LABEL[tutorial.category]].join(' · ');
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export default function TutorialGuide({
  tutorial,
  step,
  onStep,
  onApply,
  onAction,
  onVerify,
  check = { status: 'idle' },
  busy = false,
  onStart,
  onClose,
  variant = 'dock',
}: {
  tutorial: Tutorial | null;
  step: number;
  onStep: (index: number) => void;
  onApply: (files: FileMap, file?: string, label?: 'checkpoint' | 'solution') => void;
  onAction: (action: TutorialAction) => void;
  /** Runs the package tests for Check my work. */
  onVerify?: () => void;
  check?: GuideCheck;
  /** True while a build, test or deploy runs, so actions explain why they wait. */
  busy?: boolean;
  onStart: (id: string) => void;
  onClose: () => void;
  /** dock: beside the editor. float: slide-over on tablets. sheet: bottom sheet on phones. */
  variant?: 'dock' | 'float' | 'sheet';
}) {
  const total = tutorial?.steps.length ?? 0;
  const index = Math.min(step, Math.max(0, total - 1));
  const current = tutorial?.steps[index];
  const [view, setView] = useState<'theory' | 'practice'>(step === 0 ? 'theory' : 'practice');
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [solutionOpen, setSolutionOpen] = useState<number | null>(null);
  const busyReason = 'Wait for the current build, test or deploy to finish.';

  const go = (position: number) => {
    setSolutionOpen(null);
    onStep(position);
  };

  const primaryAction = current?.action ?? null;
  const verifyIsPrimary = Boolean(current?.verify && !primaryAction);

  return (
    <div className="guide-panel flex h-full min-h-0 min-w-0 flex-col text-[14px]" style={{ background: 'var(--color-surface)' }}>
      {variant === 'sheet' && (
        <div className="flex justify-center pt-2" aria-hidden="true">
          <span className="h-1 w-10 rounded-full" style={{ background: 'var(--color-hairline)' }} />
        </div>
      )}
      <div className="flex shrink-0 items-center gap-2 border-b px-4 py-2" style={{ borderColor: 'var(--color-hairline)' }}>
        <span className="text-[13px] font-medium" style={{ color: 'var(--color-ink-strong)' }}>Guide</span>
        {tutorial && <span className="min-w-0 truncate text-[13px]" style={{ color: 'var(--color-ink-subtle)' }}>{tutorial.title}</span>}
        <button type="button" aria-label="Hide guide" title="Hide guide" onClick={onClose} className="ctl ctl-ghost ml-auto w-11 shrink-0 px-0 md:w-8">
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4 L12 12 M12 4 L4 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
        </button>
      </div>

      {tutorial && current && (
        <div className="flex shrink-0 gap-4 border-b px-4" role="tablist" aria-label="Guide sections" style={{ borderColor: 'var(--color-hairline)' }}>
          {(['theory', 'practice'] as const).map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              id={'guide-tab-' + item}
              aria-selected={view === item}
              aria-controls="guide-body"
              onClick={() => setView(item)}
              className="panel-tab"
            >
              {item === 'theory' ? 'Theory' : 'Practice · ' + (index + 1) + '/' + total}
            </button>
          ))}
        </div>
      )}

      <div id="guide-body" role={tutorial ? 'tabpanel' : undefined} aria-labelledby={tutorial ? 'guide-tab-' + view : undefined} className="guide-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 py-4">
        {!tutorial || !current ? (
          <div className="flex flex-col">
            <p className="text-[14px] leading-5" style={{ color: 'var(--color-ink)' }}>Pick a guide. It opens as its own project, with theory and steps beside the editor.</p>
            <ul className="mt-3 divide-y border-y" style={{ borderColor: 'var(--color-hairline)' }}>
              {tutorials.map((item) => (
                <li key={item.id} style={{ borderColor: 'var(--color-hairline)' }}>
                  <button type="button" onClick={() => onStart(item.id)} className="guide-row w-full py-3 text-left">
                    <span className="block text-[14px] font-medium" style={{ color: 'var(--color-ink-strong)' }}>{item.title}</span>
                    <span className="mt-0.5 block text-[13px]" style={{ color: 'var(--color-ink-subtle)' }}>{item.summary}</span>
                    <span className="mt-1 block text-[12px]" style={{ color: 'var(--color-ink-subtle)' }}>{guideMeta(item)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : view === 'theory' ? (
          <article className="max-w-[68ch]">
            <p className="text-[12px]" style={{ color: 'var(--color-ink-subtle)' }}>{guideMeta(tutorial)}</p>
            <h2 className="mt-1 text-[20px] font-medium leading-[26px]" style={{ color: 'var(--color-ink-strong)' }}>{tutorial.title}</h2>
            <p className="mt-1 text-[14px] leading-5" style={{ color: 'var(--color-ink-subtle)' }}>{tutorial.summary}</p>
            <div className="mt-4 flex flex-col gap-3">
              {tutorial.theory.concept.map((paragraph) => (
                <p key={paragraph} className="text-[14px] leading-[22px]" style={{ color: 'var(--color-ink)' }}>{richText(paragraph)}</p>
              ))}
            </div>
            {tutorial.theory.note && (
              <p className="callout mt-4" data-kind="note"><span className="font-medium">Note: </span>{richText(tutorial.theory.note)}</p>
            )}
            {tutorial.theory.warning && (
              <p className="callout mt-4" data-kind="warning"><span className="font-medium">Warning: </span>{richText(tutorial.theory.warning)}</p>
            )}
            <h3 className="mt-5 text-[13px] font-medium" style={{ color: 'var(--color-ink-strong)' }}>Key takeaways</h3>
            <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-[14px] leading-5" style={{ color: 'var(--color-ink)' }}>
              {tutorial.theory.takeaways.map((item) => <li key={item}>{richText(item)}</li>)}
            </ul>
            <h3 className="mt-5 text-[13px] font-medium" style={{ color: 'var(--color-ink-strong)' }}>Read the official docs</h3>
            <ul className="mt-2 divide-y border-y" style={{ borderColor: 'var(--color-hairline)' }}>
              {tutorial.docs.map((link) => (
                <li key={link.url} style={{ borderColor: 'var(--color-hairline)' }}>
                  <a href={link.url} target="_blank" rel="noopener noreferrer" className="docs-link flex min-h-11 items-center gap-2 py-2 md:min-h-8">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px]" style={{ color: 'var(--color-ink-strong)' }}>{link.label}</span>
                      <span className="block truncate font-mono text-[12px]" style={{ color: 'var(--color-ink-subtle)' }}>{hostOf(link.url)}</span>
                    </span>
                    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style={{ color: 'var(--color-ink-subtle)' }}><path d="M4 2.5h5.5V8M9.5 2.5 3 9" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => setView('practice')} className="ctl ctl-primary mt-5 w-full sm:w-auto">
              {index === 0 ? 'Start practice' : 'Back to step ' + (index + 1)}
            </button>
          </article>
        ) : (
          <div className="max-w-[68ch]">
            <div className="flex gap-1" role="group" aria-label={'Step ' + (index + 1) + ' of ' + total}>
              {tutorial.steps.map((item, position) => (
                <button
                  key={item.title}
                  type="button"
                  title={item.title}
                  aria-label={'Go to step ' + (position + 1) + ': ' + item.title}
                  aria-current={position === index ? 'step' : undefined}
                  onClick={() => go(position)}
                  className="step-dot flex-1"
                  data-state={position < index ? 'done' : position === index ? 'current' : 'todo'}
                />
              ))}
            </div>
            <p className="mt-3 text-[12px]" style={{ color: 'var(--color-ink-subtle)' }}>Step {index + 1} of {total}</p>
            <h2 className="mt-1 text-[16px] font-medium leading-[22px]" style={{ color: 'var(--color-ink-strong)' }}>{current.title}</h2>
            <p className="mt-2 text-[14px] leading-[22px]" style={{ color: 'var(--color-ink)' }}>{richText(current.body)}</p>

            {current.tasks && current.tasks.length > 0 && (
              <fieldset className="mt-4">
                <legend className="text-[13px] font-medium" style={{ color: 'var(--color-ink-strong)' }}>Your tasks</legend>
                <ul className="mt-2 flex flex-col gap-1">
                  {current.tasks.map((task, position) => {
                    const key = tutorial.id + ':' + index + ':' + position;
                    return (
                      <li key={key}>
                        <label className="task-row">
                          <input type="checkbox" checked={Boolean(done[key])} onChange={(event) => setDone((prev) => ({ ...prev, [key]: event.target.checked }))} />
                          <span className="text-[14px] leading-5" style={{ color: 'var(--color-ink)', textDecoration: done[key] ? 'line-through' : undefined }}>{richText(task)}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            )}

            {current.hint && (
              <details className="disclosure mt-3">
                <summary>Show a hint</summary>
                <p className="px-3 pb-3 text-[13px] leading-5" style={{ color: 'var(--color-ink)' }}>{richText(current.hint)}</p>
              </details>
            )}

            {current.snippet && (
              <details className="disclosure mt-3" open={variant !== 'sheet' && !current.tasks}>
                <summary><span className="truncate font-mono text-[12px]">{current.file ?? 'snippet'}</span></summary>
                <pre className="max-h-[40vh] overflow-auto border-t px-3 py-2 font-mono text-[12px] leading-[18px]" style={{ borderColor: 'var(--color-hairline)', color: 'var(--color-ink)' }}>{current.snippet}</pre>
              </details>
            )}

            {(current.files || current.action || current.verify) && (
              <div className="mt-4 flex flex-wrap gap-2">
                {primaryAction && (
                  <button type="button" disabled={busy} title={busy ? busyReason : undefined} onClick={() => onAction(primaryAction)} className="ctl ctl-primary">
                    {ACTION_LABEL[primaryAction]}
                  </button>
                )}
                {current.verify && onVerify && (
                  <button
                    type="button"
                    disabled={busy || check.status === 'running'}
                    title={busy ? busyReason : 'Runs the package tests'}
                    onClick={onVerify}
                    className={'ctl ' + (verifyIsPrimary ? 'ctl-primary' : 'ctl-secondary')}
                  >
                    {check.status === 'running' ? <><span className="spinner" aria-hidden="true" />Checking…</> : 'Check my work'}
                  </button>
                )}
                {current.files && (
                  <button type="button" onClick={() => onApply(current.files ?? {}, current.file, 'checkpoint')} className="ctl ctl-secondary" title="Writes this step's files into the project">
                    Apply checkpoint
                  </button>
                )}
                {current.solution && (
                  <button type="button" aria-expanded={solutionOpen === index} onClick={() => setSolutionOpen(solutionOpen === index ? null : index)} className="ctl ctl-ghost">
                    {solutionOpen === index ? 'Hide solution' : 'View solution'}
                  </button>
                )}
              </div>
            )}
            {busy && (primaryAction || current.verify) && <p className="mt-2 text-[12px]" style={{ color: 'var(--color-ink-subtle)' }}>{busyReason}</p>}

            {current.verify && check.status !== 'idle' && (
              <p role="status" className="callout mt-3" data-kind={check.status === 'passed' ? 'success' : check.status === 'failed' ? 'error' : 'note'}>
                {check.status === 'running' && 'Running the tests…'}
                {check.status === 'passed' && <><span className="font-medium">Passed: </span>{check.detail}</>}
                {check.status === 'failed' && <><span className="font-medium">Not yet: </span>{check.detail}</>}
              </p>
            )}

            {current.solution && solutionOpen === index && (
              <div className="mt-3 overflow-hidden rounded-[10px] border" style={{ borderColor: 'var(--color-hairline)' }}>
                {Object.entries(current.solution).map(([path, text]) => (
                  <div key={path}>
                    <p className="border-b px-3 py-2 font-mono text-[12px]" style={{ borderColor: 'var(--color-hairline)', color: 'var(--color-ink-subtle)' }}>{path}</p>
                    <pre className="max-h-[40vh] overflow-auto px-3 py-2 font-mono text-[12px] leading-[18px]" style={{ color: 'var(--color-ink)' }}>{text}</pre>
                  </div>
                ))}
                <div className="flex flex-wrap items-center gap-2 border-t px-3 py-2" style={{ borderColor: 'var(--color-hairline)' }}>
                  <span className="min-w-0 flex-1 text-[12px]" style={{ color: 'var(--color-ink-subtle)' }}>Applying replaces {Object.keys(current.solution).join(', ')}.</span>
                  <button type="button" onClick={() => onApply(current.solution ?? {}, current.file, 'solution')} className="ctl ctl-secondary">Apply solution</button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {tutorial && current && view === 'practice' && (
        <div className="flex shrink-0 items-center gap-2 border-t px-4 py-2" style={{ borderColor: 'var(--color-hairline)' }}>
          <button type="button" disabled={index === 0} title={index === 0 ? 'This is the first step' : undefined} onClick={() => go(index - 1)} className="ctl ctl-secondary flex-1">Back</button>
          <button type="button" disabled={index >= total - 1} title={index >= total - 1 ? 'This is the last step' : undefined} onClick={() => go(index + 1)} className="ctl ctl-secondary flex-1">Next step</button>
        </div>
      )}
    </div>
  );
}
