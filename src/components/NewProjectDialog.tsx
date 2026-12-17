// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useState } from 'react';
import Modal from '@/components/Modal';
import { moveName, projectNameError, starters, type Starter } from '@/lib/starters';

export interface NewProjectChoice {
  name: string;
  starter: Starter;
}

const RUNTIME_LABEL: Record<Starter['runtime'], string> = {
  browser: 'Runs in browser',
  node: 'Node runner',
};

/** Name + starter picker. One primary action: Create project. */
export default function NewProjectDialog({ onCreate, onClose }: { onCreate: (choice: NewProjectChoice) => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const [starterId, setStarterId] = useState<Starter['id']>('move');
  const [submitted, setSubmitted] = useState(false);
  const starter = starters.find((item) => item.id === starterId) ?? starters[0];
  const error = projectNameError(name);
  const showError = submitted && error;
  const packageName = name.trim() ? moveName(name) : null;
  const hasMove = starter.id !== 'blank';

  const submit = () => {
    setSubmitted(true);
    if (error) {
      document.getElementById('new-project-name')?.focus();
      return;
    }
    onCreate({ name: name.trim(), starter });
  };

  return (
    <Modal onClose={onClose} labelledBy="new-project-title" describedBy="new-project-desc" size="md">
      <form onSubmit={(event) => { event.preventDefault(); submit(); }} noValidate>
        <h2 id="new-project-title" className="text-[20px] font-medium leading-[26px]" style={{ color: 'var(--color-ink-strong)' }}>New project</h2>
        <p id="new-project-desc" className="mt-1 text-[14px] leading-5" style={{ color: 'var(--color-ink-subtle)' }}>
          Name it and pick a starter. You can push it to GitHub any time from the Git tab.
        </p>

        <label htmlFor="new-project-name" className="mt-5 block text-[13px] font-medium" style={{ color: 'var(--color-ink-subtle)' }}>Project name</label>
        <input
          id="new-project-name"
          data-autofocus
          className="field mt-2"
          value={name}
          autoComplete="off"
          onChange={(event) => setName(event.target.value)}
          placeholder="Counter dApp"
          aria-invalid={showError ? true : undefined}
          aria-describedby="new-project-name-help"
        />
        <p id="new-project-name-help" className="mt-1 text-[12px]" style={{ color: showError ? 'var(--color-danger)' : 'var(--color-ink-subtle)' }}>
          {showError
            ? error
            : hasMove && packageName
              ? <>Move package name: <span className="font-mono">{packageName}</span></>
              : 'Letters, numbers and spaces work. yp. makes the package names for you.'}
        </p>

        <fieldset className="mt-5">
          <legend className="text-[13px] font-medium" style={{ color: 'var(--color-ink-subtle)' }}>Starter</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {starters.map((item) => (
              <label key={item.id} className="choice-card">
                <input type="radio" name="starter" value={item.id} checked={starterId === item.id} onChange={() => setStarterId(item.id)} />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-medium" style={{ color: 'var(--color-ink-strong)' }}>{item.name}</span>
                    <span className="status-badge" data-status={item.runtime === 'browser' ? 'added' : 'info'}>{RUNTIME_LABEL[item.runtime]}</span>
                  </span>
                  <span className="mt-1 block text-[13px] leading-5" style={{ color: 'var(--color-ink-subtle)' }}>{item.description}</span>
                  <span className="mt-1 block font-mono text-[12px]" style={{ color: 'var(--color-ink-subtle)' }}>{item.stack}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {starter.runtime === 'node' && (
          <p className="mt-4 rounded-[10px] border px-3 py-2 text-[13px] leading-5" style={{ borderColor: 'var(--color-hairline)', background: 'var(--status-info-fill)', color: 'var(--status-info-ink)' }}>
            <span className="font-medium">Note:</span> this starter runs with Run in Node, which opens the WebContainer runner in a new tab. It works best in desktop Chrome, Edge or Firefox.
          </p>
        )}

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="dialog-btn h-11 rounded-full px-4 text-[13px] font-medium sm:h-10">Cancel</button>
          <button type="submit" className="dialog-btn-primary h-11 rounded-full px-4 text-[13px] font-semibold sm:h-10">Create project</button>
        </div>
      </form>
    </Modal>
  );
}
