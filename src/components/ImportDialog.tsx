// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useState } from 'react';
import Modal from '@/components/Modal';
import { downloadGitHubPackage, downloadGitHubRepo, type GitHubScan, type ImportedRepo } from '@/lib/github';
import type { GitHubClient } from '@/lib/github-client';
import { REPO_KIND_LABEL, formatBytes } from '@/lib/packages';
import type { ImportMode } from '@/lib/types';

const KIND_HINT: Record<GitHubScan['kind'], string> = {
  move: 'Move package found. Open just the contract, or the whole codebase.',
  'fullstack-sui': 'Move package and a Sui SDK app found. Open just the contract, or the whole codebase.',
  'sui-app': 'No Move package, but this app uses the Sui SDK. It opens as a Sui app workspace.',
  general: 'No Move package or Sui SDK found. It opens as a general workspace.',
};

/**
 * After a GitHub scan: choose Contract only or Whole repo, pick the Move package, then import.
 * One primary action, whose label names the outcome.
 */
export default function ImportDialog({
  scan,
  client,
  onImported,
  onClose,
}: {
  scan: GitHubScan;
  client: GitHubClient;
  onImported: (imported: ImportedRepo) => void;
  onClose: () => void;
}) {
  const hasPackages = scan.packages.length > 0;
  const [mode, setMode] = useState<ImportMode>(hasPackages ? 'contract' : 'repo');
  const [contractDir, setContractDir] = useState(scan.selectedDir ?? scan.packages[0]?.dir ?? '');
  const [repoDir, setRepoDir] = useState(scan.selectedDir ?? scan.packages[0]?.dir ?? '');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState('');
  const busy = progress !== null;
  const repoName = scan.location.owner + '/' + scan.location.repo;
  const wholeBlocked = Boolean(scan.wholeRepoError);
  const skipped = scan.wholeRepo.skipped;
  const skippedCount = skipped.binary + skipped['ignored-folder'] + skipped['too-large'] + skipped.lockfile;

  const run = async () => {
    setError('');
    setProgress({ done: 0, total: 0 });
    try {
      const onProgress = (done: number, total: number) => setProgress({ done, total });
      const imported = mode === 'contract'
        ? await downloadGitHubPackage(scan, contractDir, client, onProgress)
        : await downloadGitHubRepo(scan, { movePackageDir: hasPackages ? repoDir : undefined, client, onProgress });
      onImported(imported);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setProgress(null);
    }
  };

  const primaryLabel = busy
    ? (progress && progress.total > 0 ? 'Downloading ' + progress.done + ' of ' + progress.total + ' files…' : 'Starting download…')
    : mode === 'contract' ? 'Import contract' : 'Import whole repo';
  const primaryDisabled = busy || (mode === 'repo' && wholeBlocked) || (mode === 'contract' && !hasPackages);

  return (
    <Modal onClose={busy ? () => {} : onClose} labelledBy="import-title" describedBy="import-summary" size="md">
      <div className="flex flex-wrap items-center gap-2">
        <span className="status-badge" data-status="info">{REPO_KIND_LABEL[scan.kind]}</span>
        <span className="font-mono text-[12px]" style={{ color: 'var(--color-ink-subtle)' }}>{scan.location.ref} · {scan.commit.slice(0, 7)}</span>
      </div>
      <h2 id="import-title" className="mt-3 break-words text-[20px] font-medium leading-[26px]" style={{ color: 'var(--color-ink-strong)' }}>
        Import {repoName}
      </h2>
      <p id="import-summary" className="mt-1 text-[14px] leading-5" style={{ color: 'var(--color-ink-subtle)' }}>
        {KIND_HINT[scan.kind]}
      </p>

      <fieldset className="mt-5" disabled={busy}>
        <legend className="text-[13px] font-medium" style={{ color: 'var(--color-ink-subtle)' }}>What to import</legend>
        <div className="mt-2 flex flex-col gap-2">
          <label className="choice-card">
            <input type="radio" name="import-mode" value="contract" checked={mode === 'contract'} disabled={!hasPackages} onChange={() => setMode('contract')} />
            <span className="min-w-0">
              <span className="block text-[14px] font-medium" style={{ color: 'var(--color-ink-strong)' }}>Contract only</span>
              <span className="mt-0.5 block text-[13px] leading-5" style={{ color: 'var(--color-ink-subtle)' }}>
                {hasPackages
                  ? 'Just the Move package: Move.toml, sources and tests. Fast and light.'
                  : 'Not available: this repository has no Move.toml.'}
              </span>
            </span>
          </label>
          <label className="choice-card">
            <input type="radio" name="import-mode" value="repo" checked={mode === 'repo'} disabled={wholeBlocked} onChange={() => setMode('repo')} />
            <span className="min-w-0">
              <span className="block text-[14px] font-medium" style={{ color: 'var(--color-ink-strong)' }}>Whole repo</span>
              <span className="mt-0.5 block text-[13px] leading-5" style={{ color: 'var(--color-ink-subtle)' }}>
                {wholeBlocked
                  ? scan.wholeRepoError
                  : (
                    <>
                      <span className="tnum">{scan.wholeRepo.files.length}</span> files, <span className="tnum">{formatBytes(scan.wholeRepo.bytes)}</span>.
                      {skippedCount > 0 && <> Skips <span className="tnum">{skippedCount}</span> binary, build and dependency files.</>}
                      {hasPackages ? ' Build, Test and Deploy use the Move package you pick.' : ' Every file stays editable and ready to push back.'}
                    </>
                  )}
              </span>
            </span>
          </label>
        </div>
      </fieldset>

      {hasPackages && scan.packages.length > 1 && (
        <div className="mt-4">
          <label htmlFor="import-package" className="block text-[13px] font-medium" style={{ color: 'var(--color-ink-subtle)' }}>
            {mode === 'contract' ? 'Move package to import' : 'Move package to build'}
          </label>
          <select
            id="import-package"
            className="field mt-2"
            disabled={busy}
            value={mode === 'contract' ? contractDir : repoDir}
            onChange={(event) => (mode === 'contract' ? setContractDir(event.target.value) : setRepoDir(event.target.value))}
          >
            {scan.packages.map((item) => (
              <option key={item.dir || '(root)'} value={item.dir}>{(item.dir || '(repo root)') + (item.hasSources ? '' : ' (no sources)')}</option>
            ))}
          </select>
          <p className="mt-1 text-[12px]" style={{ color: 'var(--color-ink-subtle)' }}>
            <span className="tnum">{scan.packages.length}</span> Move packages found. The best guess is first.
          </p>
        </div>
      )}
      {hasPackages && scan.packages.length === 1 && (
        <p className="mt-4 text-[13px]" style={{ color: 'var(--color-ink-subtle)' }}>
          Move package: <span className="font-mono text-[12px]" style={{ color: 'var(--color-ink)' }}>{scan.packages[0].dir || '(repo root)'}</span>
        </p>
      )}

      <div role="status" aria-live="polite" className="mt-4 min-h-1.5">
        {busy && progress && progress.total > 0 && (
          <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ background: 'var(--color-surface-2)' }}>
            <div className="h-full rounded-full" style={{ width: Math.round((progress.done / progress.total) * 100) + '%', background: 'var(--color-accent)' }} />
          </div>
        )}
        <span className="sr-only">{busy ? primaryLabel : ''}</span>
      </div>
      {error && <p role="alert" className="mt-2 text-[13px]" style={{ color: 'var(--color-danger)' }}>{error}</p>}

      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={onClose} disabled={busy} className="dialog-btn h-11 rounded-full px-4 text-[13px] font-medium sm:h-10">Cancel</button>
        <button
          type="button"
          data-autofocus
          onClick={() => { void run(); }}
          disabled={primaryDisabled}
          aria-busy={busy}
          className="dialog-btn-primary inline-flex h-11 items-center justify-center gap-2 rounded-full px-4 text-[13px] font-semibold disabled:opacity-50 sm:h-10"
        >
          {busy && <span className="spinner" aria-hidden="true" />}
          <span className="tnum">{primaryLabel}</span>
        </button>
      </div>
    </Modal>
  );
}
