// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Modal from '@/components/Modal';
import { listUserRepos, scanGitHubRepo, type GitHubRepoSummary, type GitHubScan } from '@/lib/github';
import { GitHubError, type GitHubClient, type GitHubUser } from '@/lib/github-client';

function shortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function GitHubRepoPickerDialog({
  client,
  user,
  reconnectHref,
  onScanned,
  onClose,
}: {
  client: GitHubClient;
  user?: GitHubUser;
  reconnectHref: string;
  onScanned: (scan: GitHubScan, client: GitHubClient) => void;
  onClose: () => void;
}) {
  const [repos, setRepos] = useState<GitHubRepoSummary[] | null>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const [authExpired, setAuthExpired] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setAuthExpired(false);
    try {
      const list = await listUserRepos(client);
      setRepos(list);
      setSelected((prev) => (prev && list.some((item) => item.fullName === prev) ? prev : list[0]?.fullName ?? ''));
    } catch (err) {
      setRepos([]);
      setAuthExpired(err instanceof GitHubError && err.status === 401);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const list = repos ?? [];
    const term = query.trim().toLowerCase();
    if (!term) return list;
    return list.filter(
      (item) =>
        item.fullName.toLowerCase().includes(term) ||
        (item.description ?? '').toLowerCase().includes(term) ||
        (item.language ?? '').toLowerCase().includes(term),
    );
  }, [repos, query]);

  const chosen = useMemo(
    () => filtered.find((item) => item.fullName === selected) ?? filtered[0] ?? null,
    [filtered, selected],
  );

  const scanSelected = async (target: GitHubRepoSummary | null) => {
    if (!target || scanning) return;
    setScanning(true);
    setError('');
    try {
      const scan = await scanGitHubRepo(target.htmlUrl, client);
      onScanned(scan, client);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setScanning(false);
    }
  };

  return (
    <Modal onClose={scanning ? () => {} : onClose} labelledBy="gh-picker-title" describedBy="gh-picker-summary" size="md">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="status-badge" data-status="info">
          {user ? 'GitHub @' + user.login : 'GitHub connected'}
        </span>
        {repos && !loading && (
          <span className="text-[12px] tnum" style={{ color: 'var(--color-ink-subtle)' }}>
            {filtered.length} of {repos.length} repositories
          </span>
        )}
      </div>

      <h2 id="gh-picker-title" className="mt-3 text-[20px] font-medium leading-[26px]" style={{ color: 'var(--color-ink-strong)' }}>
        Choose a repository
      </h2>
      <p id="gh-picker-summary" className="mt-1 text-[14px] leading-5" style={{ color: 'var(--color-ink-subtle)' }}>
        Pick one of your public or private repositories. Next you will choose Contract only or Whole repo.
      </p>

      <div className="mt-4">
        <input
          data-autofocus
          type="search"
          aria-label="Filter repositories"
          value={query}
          disabled={loading || scanning}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter by name, language or description…"
          className="dialog-field h-10 w-full rounded-xl px-3 text-[14px]"
        />
      </div>

      <div className="mt-3 max-h-[300px] overflow-y-auto pr-1">
        {loading ? (
          <div className="flex items-center gap-2 py-8 text-[14px]" style={{ color: 'var(--color-ink-subtle)' }}>
            <span className="spinner" aria-hidden="true" />
            <span>Loading your repositories…</span>
          </div>
        ) : filtered.length === 0 ? (
          <p className="py-8 text-center text-[14px]" style={{ color: 'var(--color-ink-subtle)' }}>
            {repos && repos.length > 0 ? 'No repositories match that filter.' : 'No repositories found on this GitHub account.'}
          </p>
        ) : (
          <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="Your GitHub repositories">
            {filtered.map((item) => {
              const isSelected = chosen?.fullName === item.fullName;
              return (
                <label
                  key={item.id}
                  className="choice-card cursor-pointer"
                  onDoubleClick={() => { void scanSelected(item); }}
                >
                  <input
                    type="radio"
                    name="github-repo"
                    value={item.fullName}
                    checked={isSelected}
                    disabled={scanning}
                    onChange={() => setSelected(item.fullName)}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="break-all text-[14px] font-medium" style={{ color: 'var(--color-ink-strong)' }}>
                        {item.fullName}
                      </span>
                      {item.private && (
                        <span
                          className="rounded-full border px-2 py-0.5 text-[11px] font-medium"
                          style={{ borderColor: 'var(--color-hairline)', color: 'var(--color-ink-subtle)' }}
                        >
                          Private
                        </span>
                      )}
                    </span>
                    {item.description && (
                      <span className="mt-0.5 block truncate text-[13px]" style={{ color: 'var(--color-ink-subtle)' }}>
                        {item.description}
                      </span>
                    )}
                    <span className="mt-1 flex flex-wrap gap-3 text-[12px]" style={{ color: 'var(--color-ink-subtle)' }}>
                      {item.language && <span>{item.language}</span>}
                      <span>{item.defaultBranch}</span>
                      {item.updatedAt && <span>Updated {shortDate(item.updatedAt)}</span>}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[13px]" style={{ color: 'var(--color-danger)' }}>
          <span>{error}</span>
          {authExpired ? (
            <a href={reconnectHref} className="underline font-medium">Reconnect GitHub</a>
          ) : (
            <button type="button" onClick={() => { void load(); }} className="underline font-medium">Retry</button>
          )}
        </div>
      )}

      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={onClose} disabled={scanning} className="dialog-btn h-11 rounded-full px-4 text-[13px] font-medium sm:h-10">
          Cancel
        </button>
        <button
          type="button"
          onClick={() => { void scanSelected(chosen); }}
          disabled={loading || scanning || !chosen}
          aria-busy={scanning}
          className="dialog-btn-primary inline-flex h-11 items-center justify-center gap-2 rounded-full px-4 text-[13px] font-semibold disabled:opacity-50 sm:h-10"
        >
          {scanning && <span className="spinner" aria-hidden="true" />}
          <span>{scanning ? 'Scanning repository…' : 'Continue'}</span>
        </button>
      </div>
    </Modal>
  );
}
