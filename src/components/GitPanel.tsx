// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import DiffView from '@/components/DiffView';
import Modal from '@/components/Modal';
import { STATUS_LABEL, STATUS_LETTER, type FileChange } from '@/lib/git-diff';
import {
  directClient,
  forgetToken,
  resolveGitHubClient,
  saveToken,
  savedToken,
  tokenUser,
  type GitHubClient,
  type GitHubSession,
  type GitHubUser,
} from '@/lib/github-client';
import {
  branchNameError,
  branchUrl,
  commitUrl,
  createBranch,
  linkExistingImport,
  listBranches,
  projectChanges,
  publishRepository,
  pullChanges,
  pushChanges,
  repoNameError,
  suggestRepoName,
  switchBranch,
  type BranchInfo,
} from '@/lib/git-sync';
import { githubOriginLink } from '@/lib/packages';
import type { FileMap, GitLink, Project } from '@/lib/types';

type Busy = null | 'connect' | 'push' | 'pull' | 'branch' | 'publish' | 'link';
type Note = { kind: 'ok' | 'error'; text: string; href?: string; hrefLabel?: string } | null;

/** Short sha, full value in the title. */
function Sha({ sha }: { sha: string }) {
  return <span className="font-mono text-[12px]" title={sha}>{sha.slice(0, 7)}</span>;
}

export default function GitPanel({
  project,
  onChange,
}: {
  project: Project;
  /** Saves the project. filesReplaced is set when a pull or branch switch rewrote files. */
  onChange: (next: Project, filesReplaced?: boolean) => void;
}) {
  const [client, setClient] = useState<GitHubClient | null>(null);
  const [session, setSession] = useState<GitHubSession | null>(null);
  const [user, setUser] = useState<GitHubUser | undefined>();
  const [tokenDraft, setTokenDraft] = useState('');
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [progress, setProgress] = useState('');
  const [note, setNote] = useState<Note>(null);
  const [message, setMessage] = useState('');
  const [branches, setBranches] = useState<BranchInfo[] | null>(null);
  const [newBranch, setNewBranch] = useState('');
  const [repoName, setRepoName] = useState(() => suggestRepoName(project.name));
  const [description, setDescription] = useState('');
  const [isPrivate, setIsPrivate] = useState(true);
  const [diffPath, setDiffPath] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const git = project.git;
  const changes = useMemo(() => projectChanges(project), [project]);
  const signedIn = Boolean(client && client.kind !== 'anonymous');
  const origin = githubOriginLink(project.origin);

  const connect = useCallback(async () => {
    const resolved = await resolveGitHubClient();
    setSession(resolved.session);
    setClient(resolved.client);
    if (resolved.client.kind === 'token') {
      try {
        setUser(await tokenUser(resolved.client));
      } catch (err) {
        setUser(undefined);
        setNote({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
      }
    } else {
      setUser(resolved.user);
    }
  }, []);

  useEffect(() => {
    void connect();
  }, [connect]);

  useEffect(() => {
    if (!git || !client) return;
    let live = true;
    listBranches(client, git)
      .then((list) => { if (live) setBranches(list); })
      .catch(() => { if (live) setBranches(null); });
    return () => { live = false; };
  }, [client, git?.owner, git?.repo, git?.branch]); // eslint-disable-line react-hooks/exhaustive-deps

  const fail = (err: unknown) => setNote({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
  const progressText = (verb: string) => (done: number, total: number) => setProgress(total ? verb + ' ' + done + ' of ' + total + ' files…' : '');

  const applyToken = async () => {
    const value = tokenDraft.trim();
    if (!value) return;
    setBusy('connect');
    setNote(null);
    try {
      const found = await tokenUser(directClient(value));
      saveToken(value, remember);
      setTokenDraft('');
      setUser(found);
      setClient(directClient(value));
      setNote({ kind: 'ok', text: 'Connected as ' + found.login + '.' });
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async () => {
    setNote(null);
    if (savedToken()) forgetToken();
    if (session?.connected) await fetch('/api/github/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => undefined);
    setUser(undefined);
    await connect();
  };

  const withGit = (next: GitLink, files?: FileMap): Project => ({
    ...project,
    files: files ?? project.files,
    git: next,
    lastEdited: Date.now(),
  });

  const push = async () => {
    if (!client || !git) return;
    setBusy('push');
    setNote(null);
    try {
      const result = await pushChanges(client, project, message);
      onChange(withGit(result.git));
      setMessage('');
      setNote({ kind: 'ok', text: 'Pushed ' + result.pushed + ' file' + (result.pushed === 1 ? '' : 's') + ' to ' + git.branch + '.', href: commitUrl(git, result.commit), hrefLabel: 'View commit' });
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const pull = async () => {
    if (!client || !git) return;
    setBusy('pull');
    setNote(null);
    try {
      const result = await pullChanges(client, project, progressText('Downloading'));
      if (result.upToDate) {
        onChange(withGit(result.git));
        setNote({ kind: 'ok', text: git.branch + ' is up to date.' });
      } else {
        onChange(withGit(result.git, result.files), true);
        setNote(result.conflicts.length > 0
          ? { kind: 'error', text: result.conflicts.length + ' file' + (result.conflicts.length === 1 ? '' : 's') + ' changed here and on GitHub: ' + result.conflicts.join(', ') + '. Keep the right lines between the <<<<<<< and >>>>>>> markers, then push.' }
          : { kind: 'ok', text: 'Pulled ' + result.updated.length + ' updated file' + (result.updated.length === 1 ? '' : 's') + ' from ' + git.branch + '.' });
      }
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
      setProgress('');
    }
  };

  const changeBranch = async (name: string) => {
    if (!client || !git || name === git.branch) return;
    setBusy('branch');
    setNote(null);
    try {
      const result = await switchBranch(client, project, name, progressText('Downloading'));
      onChange(withGit(result.git, result.files), true);
      setNote({ kind: 'ok', text: 'Switched to ' + name + '.' });
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
      setProgress('');
    }
  };

  const addBranch = async () => {
    if (!client || !git) return;
    setBusy('branch');
    setNote(null);
    try {
      const next = await createBranch(client, git, newBranch);
      onChange(withGit(next));
      setNewBranch('');
      setNote({ kind: 'ok', text: 'Created ' + next.branch + '. Your next push goes there.', href: branchUrl(next), hrefLabel: 'Open branch' });
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const publish = async () => {
    if (!client) return;
    setBusy('publish');
    setNote(null);
    try {
      const result = await publishRepository(client, project, { name: repoName, private: isPrivate, description });
      onChange(withGit(result.git));
      setNote({ kind: 'ok', text: 'Published ' + result.git.owner + '/' + result.git.repo + '.', href: result.htmlUrl, hrefLabel: 'Open repository' });
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const link = async () => {
    if (!client || !origin) return;
    setBusy('link');
    setNote(null);
    try {
      const next = await linkExistingImport(client, project, origin.owner, origin.repo);
      onChange(withGit(next));
      setNote({ kind: 'ok', text: 'Linked to ' + origin.owner + '/' + origin.repo + '. Changes are measured against ' + next.branch + '.' });
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const discard = (paths: string[]) => {
    if (!git) return;
    const files = { ...project.files };
    for (const path of paths) {
      if (git.baseFiles[path] === undefined) delete files[path];
      else files[path] = git.baseFiles[path];
    }
    onChange({ ...project, files, lastEdited: Date.now() }, true);
    setDiffPath(null);
    setConfirmDiscard(false);
  };

  const diffChange: FileChange | undefined = diffPath ? changes.find((item) => item.path === diffPath) : undefined;
  const pushReason = !git ? '' : !signedIn ? 'Connect GitHub to push.' : changes.length === 0 ? 'No changes to push yet.' : !message.trim() ? 'Write a commit message to push.' : '';
  const branchError = newBranch ? branchNameError(newBranch) : null;
  const nameError = repoName ? repoNameError(repoName) : 'Give the repository a name.';

  const sectionLabel = 'px-3 pb-2 pt-4 text-[12px] font-medium';
  const subtle = { color: 'var(--color-ink-subtle)' } as const;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-4 text-[13px]" style={{ color: 'var(--color-ink)' }}>
      {/* Account */}
      <section aria-labelledby="git-account" className="border-b pb-3" style={{ borderColor: 'var(--color-hairline)' }}>
        <h3 id="git-account" className={sectionLabel} style={subtle}>GitHub account</h3>
        {client === null ? (
          <p className="px-3" style={subtle}>Checking GitHub…</p>
        ) : signedIn ? (
          <div className="flex items-center gap-2 px-3">
            {user?.avatarUrl ? <img src={user.avatarUrl} alt="" width={20} height={20} className="h-5 w-5 rounded-full" /> : null}
            <span className="min-w-0 flex-1 truncate" style={{ color: 'var(--color-ink-strong)' }}>
              {user?.login ?? 'Connected'}
              <span className="ml-1 text-[12px]" style={subtle}>{client.kind === 'token' ? '· token' : '· OAuth'}</span>
            </span>
            <button type="button" className="ctl ctl-ghost" onClick={() => { void disconnect(); }}>Disconnect</button>
          </div>
        ) : (
          <div className="flex flex-col gap-2 px-3">
            {session?.configured ? (
              <a
                className="ctl ctl-secondary w-full"
                href={'/api/github/auth?returnTo=' + encodeURIComponent(typeof window === 'undefined' ? '/' : window.location.pathname + window.location.search)}
              >
                Connect GitHub
              </a>
            ) : (
              <p className="text-[12px] leading-4" style={subtle}>GitHub sign-in is not set up on this server. Use a personal access token instead.</p>
            )}
            <form className="flex flex-col gap-2" onSubmit={(event) => { event.preventDefault(); void applyToken(); }}>
              <label htmlFor="git-token" className="text-[13px] font-medium" style={subtle}>Personal access token</label>
              <input
                id="git-token"
                type="password"
                autoComplete="off"
                className="field font-mono"
                value={tokenDraft}
                onChange={(event) => setTokenDraft(event.target.value)}
                placeholder="github_pat_…"
                aria-describedby="git-token-help"
              />
              <p id="git-token-help" className="text-[12px] leading-4" style={subtle}>
                Needs Contents: read and write (fine-grained) or the repo scope (classic). It stays in this browser.
              </p>
              <label className="flex min-h-6 items-center gap-2 text-[13px]">
                <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} className="h-4 w-4" style={{ accentColor: 'var(--color-accent)' }} />
                Remember on this browser
              </label>
              <button type="submit" className="ctl ctl-secondary" disabled={busy === 'connect' || !tokenDraft.trim()} aria-busy={busy === 'connect'}>
                {busy === 'connect' && <span className="spinner" aria-hidden="true" />}
                Use token
              </button>
            </form>
          </div>
        )}
      </section>

      {/* Repository */}
      {git ? (
        <>
          <section aria-labelledby="git-repo" className="border-b pb-3" style={{ borderColor: 'var(--color-hairline)' }}>
            <h3 id="git-repo" className={sectionLabel} style={subtle}>Repository</h3>
            <div className="px-3">
              <a href={branchUrl(git)} target="_blank" rel="noreferrer" className="block truncate font-medium underline-offset-2 hover:underline" style={{ color: 'var(--color-ink-strong)' }}>
                {git.owner}/{git.repo}{git.subdir ? '/' + git.subdir : ''}
              </a>
              <p className="mt-0.5 text-[12px]" style={subtle}>
                {git.mode === 'contract' ? 'Contract only' : 'Whole repo'} · base <Sha sha={git.baseCommit} />
              </p>
              <label htmlFor="git-branch" className="mt-3 block text-[13px] font-medium" style={subtle}>Branch</label>
              <select
                id="git-branch"
                className="field mt-2"
                value={git.branch}
                disabled={!client || busy !== null}
                onChange={(event) => { void changeBranch(event.target.value); }}
              >
                {(branches && branches.some((item) => item.name === git.branch) ? branches : [{ name: git.branch, sha: git.baseCommit }, ...(branches ?? [])]).map((branch) => (
                  <option key={branch.name} value={branch.name}>{branch.name}</option>
                ))}
              </select>
              <form className="mt-2 flex gap-2" onSubmit={(event) => { event.preventDefault(); void addBranch(); }}>
                <label htmlFor="git-new-branch" className="sr-only">New branch name</label>
                <input id="git-new-branch" className="field min-w-0 flex-1 font-mono" value={newBranch} onChange={(event) => setNewBranch(event.target.value)} placeholder="new-branch" aria-invalid={branchError ? true : undefined} aria-describedby={branchError ? 'git-branch-error' : undefined} />
                <button type="submit" className="ctl ctl-secondary shrink-0" disabled={!signedIn || !newBranch.trim() || Boolean(branchError) || busy !== null}>Create branch</button>
              </form>
              {branchError && <p id="git-branch-error" className="mt-1 text-[12px]" style={{ color: 'var(--color-danger)' }}>{branchError}</p>}
              <button type="button" className="ctl ctl-secondary mt-2 w-full" disabled={!client || busy !== null} aria-busy={busy === 'pull'} onClick={() => { void pull(); }}>
                {busy === 'pull' && <span className="spinner" aria-hidden="true" />}
                Pull latest
              </button>
            </div>
          </section>

          {/* Changes */}
          <section aria-labelledby="git-changes" className="pb-3">
            <h3 id="git-changes" className={sectionLabel + ' flex items-center'} style={subtle}>
              <span className="flex-1">Changes</span>
              <span className="tnum">{changes.length}</span>
            </h3>
            {changes.length === 0 ? (
              <p className="px-3 text-[13px] leading-5" style={subtle}>No changes since <Sha sha={git.baseCommit} />. Edits you make show up here.</p>
            ) : (
              <ul className="border-y" style={{ borderColor: 'var(--color-hairline)' }}>
                {changes.map((change) => (
                  <li key={change.path}>
                    <button type="button" className="change-row" onClick={() => setDiffPath(change.path)} title={'View changes in ' + change.path}>
                      <span className="status-badge" data-status={change.status} aria-label={STATUS_LABEL[change.status]}>{STATUS_LETTER[change.status]}</span>
                      <span className="min-w-0 flex-1 truncate font-mono text-[12px]" style={{ color: 'var(--color-ink-strong)', direction: 'rtl', textAlign: 'left' }}>{'\u200e' + change.path}</span>
                      <span className="tnum text-[12px]" style={{ color: 'var(--status-added-ink)' }}>+{change.additions}</span>
                      <span className="tnum text-[12px]" style={{ color: 'var(--status-deleted-ink)' }}>−{change.deletions}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <form className="mt-3 flex flex-col gap-2 px-3" onSubmit={(event) => { event.preventDefault(); void push(); }}>
              <label htmlFor="git-message" className="text-[13px] font-medium" style={subtle}>Commit message</label>
              <textarea id="git-message" className="field" rows={2} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="feat: describe the change" />
              <button type="submit" className="ctl ctl-primary" disabled={Boolean(pushReason) || busy !== null} aria-busy={busy === 'push'} aria-describedby={pushReason ? 'git-push-reason' : undefined}>
                {busy === 'push' && <span className="spinner" aria-hidden="true" />}
                {busy === 'push' ? 'Pushing…' : 'Commit and push'}
              </button>
              {pushReason && <p id="git-push-reason" className="text-[12px]" style={subtle}>{pushReason}</p>}
              {changes.length > 0 && (
                <button type="button" className="ctl ctl-ghost" onClick={() => setConfirmDiscard(true)} disabled={busy !== null}>Discard all changes</button>
              )}
            </form>
          </section>
        </>
      ) : (
        <section aria-labelledby="git-publish" className="pb-3">
          {origin && (
            <div className="border-b px-3 pb-3" style={{ borderColor: 'var(--color-hairline)' }}>
              <h3 className="pb-2 pt-4 text-[12px] font-medium" style={subtle}>Imported from GitHub</h3>
              <p className="text-[13px] leading-5">Link this project to <span className="font-medium">{origin.owner}/{origin.repo}</span> to see your changes and push them back.</p>
              <button type="button" className="ctl ctl-secondary mt-2 w-full" disabled={!client || busy !== null} aria-busy={busy === 'link'} onClick={() => { void link(); }}>
                {busy === 'link' && <span className="spinner" aria-hidden="true" />}
                Link to {origin.repo}
              </button>
            </div>
          )}
          <h3 id="git-publish" className={sectionLabel} style={subtle}>Publish to GitHub</h3>
          <form className="flex flex-col gap-2 px-3" onSubmit={(event) => { event.preventDefault(); void publish(); }}>
            <p className="text-[13px] leading-5">Create a repository on your account with every file in this project as the first commit.</p>
            <label htmlFor="git-repo-name" className="mt-1 text-[13px] font-medium" style={subtle}>Repository name</label>
            <input id="git-repo-name" className="field font-mono" value={repoName} onChange={(event) => setRepoName(event.target.value)} aria-invalid={repoName && nameError ? true : undefined} aria-describedby="git-repo-help" />
            <p id="git-repo-help" className="text-[12px]" style={repoName && nameError ? { color: 'var(--color-danger)' } : subtle}>{repoName && nameError ? nameError : 'Letters, numbers, dashes, dots and underscores.'}</p>
            <label htmlFor="git-repo-desc" className="text-[13px] font-medium" style={subtle}>Description (optional)</label>
            <input id="git-repo-desc" className="field" value={description} onChange={(event) => setDescription(event.target.value)} />
            <fieldset className="mt-1 flex gap-4">
              <legend className="sr-only">Visibility</legend>
              <label className="flex min-h-6 items-center gap-2"><input type="radio" name="git-visibility" checked={isPrivate} onChange={() => setIsPrivate(true)} style={{ accentColor: 'var(--color-accent)' }} />Private</label>
              <label className="flex min-h-6 items-center gap-2"><input type="radio" name="git-visibility" checked={!isPrivate} onChange={() => setIsPrivate(false)} style={{ accentColor: 'var(--color-accent)' }} />Public</label>
            </fieldset>
            <button type="submit" className="ctl ctl-primary mt-1" disabled={!signedIn || Boolean(nameError) || busy !== null} aria-busy={busy === 'publish'}>
              {busy === 'publish' && <span className="spinner" aria-hidden="true" />}
              {busy === 'publish' ? 'Publishing…' : 'Publish repository'}
            </button>
            {!signedIn && <p className="text-[12px]" style={subtle}>Connect GitHub to publish.</p>}
          </form>
        </section>
      )}

      <div role="status" aria-live="polite" className="px-3">
        {progress && <p className="tnum text-[12px]" style={subtle}>{progress}</p>}
        {note?.kind === 'ok' && (
          <p className="mt-2 text-[13px] leading-5" style={{ color: 'var(--status-added-ink)' }}>
            {note.text} {note.href && <a href={note.href} target="_blank" rel="noreferrer" className="underline">{note.hrefLabel}</a>}
          </p>
        )}
      </div>
      {note?.kind === 'error' && <p role="alert" className="mt-2 px-3 text-[13px] leading-5" style={{ color: 'var(--color-danger)' }}>{note.text}</p>}

      {diffChange && git && (
        <Modal onClose={() => setDiffPath(null)} labelledBy="diff-title" size="lg">
          <h2 id="diff-title" className="text-[16px] font-medium leading-5" style={{ color: 'var(--color-ink-strong)' }}>Changes since the last sync</h2>
          <p className="mt-1 text-[13px]" style={subtle}>Compared with {git.branch} at <Sha sha={git.baseCommit} />.</p>
          <div className="mt-4">
            <DiffView change={diffChange} before={git.baseFiles[diffChange.path] ?? ''} after={project.files[diffChange.path] ?? ''} />
          </div>
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="dialog-btn h-11 rounded-full px-4 text-[13px] font-medium sm:h-10" onClick={() => discard([diffChange.path])}>Discard this change</button>
            <button type="button" data-autofocus className="dialog-btn-primary h-11 rounded-full px-4 text-[13px] font-semibold sm:h-10" onClick={() => setDiffPath(null)}>Close</button>
          </div>
        </Modal>
      )}

      {confirmDiscard && (
        <Modal onClose={() => setConfirmDiscard(false)} labelledBy="discard-title">
          <h2 id="discard-title" className="text-[16px] font-medium leading-5" style={{ color: 'var(--color-ink-strong)' }}>Discard {changes.length} change{changes.length === 1 ? '' : 's'}?</h2>
          <p className="mt-2 text-[14px] leading-5">Every file goes back to {git?.branch} at the last sync. Added files are removed. This cannot be undone.</p>
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" data-autofocus className="dialog-btn h-11 rounded-full px-4 text-[13px] font-medium sm:h-10" onClick={() => setConfirmDiscard(false)}>Cancel</button>
            <button type="button" className="dialog-btn-danger h-11 rounded-full px-4 text-[13px] font-semibold sm:h-10" onClick={() => discard(changes.map((item) => item.path))}>Discard changes</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
