// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

const WalletBar = dynamic(() => import('@/components/WalletBar'), { ssr: false });
import { scanGitHubRepo, type GitHubScan, type ImportedRepo } from '@/lib/github';
import { forgetToken, resolveGitHubClient, tokenUser, type GitHubClient, type GitHubSession, type GitHubUser } from '@/lib/github-client';
import {
  classifyRepo,
  detectMovePackageDir,
  detectMovePackages,
  ignoredImportPath,
  wholeRepoSkipReason,
  packageFiles,
  packageNameFromToml,
  stripSingleRoot,
  type PackageCandidate,
} from '@/lib/packages';
import { createProject, createProjectFromFiles, duplicateProject, initStorage, loadProjects, mergeProject, removeProject, saveProjects, withProjectName } from '@/lib/storage';
import { templates } from '@/lib/templates';
import { GUIDE_CATEGORIES, tutorials, tutorialsIn, type GuideCategory } from '@/lib/tutorials';
import { guideMeta } from '@/components/TutorialGuide';
import type { FileMap, Project } from '@/lib/types';
import GitHubRepoPickerDialog from '@/components/GitHubRepoPickerDialog';
import ImportDialog from '@/components/ImportDialog';
import NewProjectDialog, { type NewProjectChoice } from '@/components/NewProjectDialog';
import Modal from '@/components/Modal';
import TopBar from '@/components/TopBar';
import { useDismiss } from '@/components/useDismiss';

type Picker = { source: 'folder'; files: FileMap; packages: PackageCandidate[] };

export default function HomeScreen() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [githubUrl, setGithubUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [picker, setPicker] = useState<Picker | null>(null);
  const [creating, setCreating] = useState(false);
  const [quickStartOpen, setQuickStartOpen] = useState(false);
  const quickStartRef = useRef<HTMLDivElement | null>(null);
  useDismiss(quickStartRef, quickStartOpen, () => setQuickStartOpen(false));
  const templateKeys = Object.keys(templates) as (keyof typeof templates)[];
  const [guideFilter, setGuideFilter] = useState<GuideCategory | 'all'>('all');
  const [guidesExpanded, setGuidesExpanded] = useState(false);
  const shownGuides = tutorialsIn(guideFilter);
  const canExpandGuides = shownGuides.length > 6;
  const visibleGuides = canExpandGuides && !guidesExpanded ? shownGuides.slice(0, 6) : shownGuides;
  const [scan, setScan] = useState<{ scan: GitHubScan; client: GitHubClient } | null>(null);
  const [ghClient, setGhClient] = useState<GitHubClient | null>(null);
  const [ghSession, setGhSession] = useState<GitHubSession | null>(null);
  const [ghUser, setGhUser] = useState<GitHubUser | undefined>();
  const [repoPickerOpen, setRepoPickerOpen] = useState(false);
  const [pendingRemove, setPendingRemove] = useState<Project | null>(null);
  const [renaming, setRenaming] = useState<Project | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [renameError, setRenameError] = useState('');

  useEffect(() => {
    let live = true;
    void initStorage().then(() => { if (live) setProjects(loadProjects()); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    let live = true;
    const params = new URLSearchParams(window.location.search);
    const wantsImport = params.get('import') === 'github';
    const oauthResult = params.get('github');
    if (wantsImport || oauthResult) {
      params.delete('import');
      params.delete('github');
      const nextSearch = params.toString();
      window.history.replaceState({}, '', window.location.pathname + (nextSearch ? '?' + nextSearch : '') + window.location.hash);
    }

    void resolveGitHubClient().then(async (resolved) => {
      if (!live) return;
      setGhSession(resolved.session);
      setGhClient(resolved.client);
      if (resolved.client.kind === 'token') {
        try {
          const found = await tokenUser(resolved.client);
          if (live) setGhUser(found);
        } catch {
          if (live) setGhUser(undefined);
        }
      } else {
        setGhUser(resolved.user);
      }
      if (wantsImport && oauthResult === 'connected' && resolved.client.kind !== 'anonymous') {
        setRepoPickerOpen(true);
      } else if (wantsImport && oauthResult === 'error') {
        setError('GitHub sign-in did not finish. Try connecting again, or paste a repository URL.');
      }
    });
    return () => { live = false; };
  }, []);

  const openProject = (project: Project) => {
    const next = mergeProject(loadProjects(), { ...project, lastEdited: Date.now() });
    saveProjects(next);
    setProjects(next);
    router.push(`/p/${project.id}`);
  };

  const createFromStarter = ({ name, starter }: NewProjectChoice) => {
    const made = starter.create(name);
    setCreating(false);
    openProject({
      ...createProjectFromFiles(name, made.files, { kind: 'template' }),
      workspace: made.workspace,
      movePackageDir: made.movePackageDir,
    });
  };

  const startTemplate = (key: keyof typeof templates) => {
    openProject(createProject(templates[key].name, key));
  };

  const startTutorial = (id: string) => {
    const tutorial = tutorials.find((item) => item.id === id);
    if (!tutorial) return;
    const project = createProjectFromFiles(tutorial.title, tutorial.files, { kind: 'template' });
    const next = mergeProject(loadProjects(), { ...project, lastEdited: Date.now() });
    saveProjects(next);
    setProjects(next);
    router.push(`/p/${project.id}?tutorial=${tutorial.id}`);
  };

  const duplicate = (project: Project) => {
    const copy = duplicateProject(project);
    const next = mergeProject(loadProjects(), copy);
    saveProjects(next);
    setProjects(next);
  };

  const commitRename = () => {
    if (!renaming) return;
    const nextProject = withProjectName(renaming, nameDraft);
    if (typeof nextProject === 'string') {
      setRenameError(nextProject);
      return;
    }
    setRenameError('');
    const next = mergeProject(loadProjects(), nextProject);
    saveProjects(next);
    setProjects(next);
    setRenaming(null);
  };

  const choosePackage = async (dir: string) => {
    if (!picker) return;
    setBusy(true);
    setError('');
    try {
      const files = packageFiles(picker.files, dir);
      const name = packageNameFromToml(files['Move.toml'] ?? '') ?? dir.split('/').pop() ?? 'Imported package';
      openProject(createProjectFromFiles(name, files, { kind: 'folder' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const importGithub = async () => {
    setBusy(true);
    setError('');
    setPicker(null);
    setScan(null);
    try {
      const resolved = await resolveGitHubClient();
      setGhSession(resolved.session);
      setGhClient(resolved.client);
      setScan({ scan: await scanGitHubRepo(githubUrl, resolved.client), client: resolved.client });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const disconnectGithub = async () => {
    forgetToken();
    try {
      await fetch('/api/github/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {
      // Ignore network errors while clearing local state.
    }
    const resolved = await resolveGitHubClient();
    setGhSession(resolved.session);
    setGhClient(resolved.client);
    setGhUser(resolved.user);
    setRepoPickerOpen(false);
  };

  const importFolder = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setBusy(true);
    setError('');
    setPicker(null);
    try {
      const raw: FileMap = {};
      // Copy the list first: the input is cleared right after this starts, which empties a live FileList.
      for (const file of Array.from(list)) {
        const path = file.webkitRelativePath || file.name;
        if (ignoredImportPath(path) || file.size > 500_000) continue;
        raw[path] = await file.text();
      }
      const files = stripSingleRoot(raw);
      const packages = detectMovePackages(Object.keys(files));
      if (packages.length === 0) {
        // No Move package: open the folder as a workspace, like a whole-repo GitHub import.
        const kept: FileMap = {};
        for (const [path, text] of Object.entries(files)) {
          if (!wholeRepoSkipReason({ path, size: text.length })) kept[path] = text;
        }
        const manifests: Record<string, string> = {};
        for (const path of Object.keys(kept)) if (path === 'package.json' || path.endsWith('/package.json')) manifests[path] = kept[path];
        const kind = classifyRepo(Object.keys(kept), manifests).kind;
        const name = list[0]?.webkitRelativePath?.split('/')[0] || 'Imported folder';
        openProject({ ...createProjectFromFiles(name, kept, { kind: 'folder' }), workspace: kind, movePackageDir: detectMovePackageDir(Object.keys(kept)) });
        return;
      }
      if (packages.length === 1) {
        const dir = packages[0].dir;
        const selected = packageFiles(files, dir);
        const name = packageNameFromToml(selected['Move.toml'] ?? '') ?? packages[0].label;
        openProject(createProjectFromFiles(name, selected, { kind: 'folder' }));
        return;
      }
      setPicker({ source: 'folder', files, packages });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const packageChoices = picker?.packages ?? [];

  const finishImport = (imported: ImportedRepo) => {
    setScan(null);
    openProject({
      ...createProjectFromFiles(imported.name, imported.files, imported.origin),
      git: imported.git,
      workspace: imported.workspace,
      movePackageDir: imported.movePackageDir,
    });
  };

  const confirmRemove = () => {
    if (!pendingRemove) return;
    const next = removeProject(loadProjects(), pendingRemove.id);
    saveProjects(next);
    setProjects(next);
    setPendingRemove(null);
  };

  return (
    <div className="min-h-screen" style={{ background: 'var(--color-canvas)', color: 'var(--color-ink)' }}>
      <TopBar>
        <WalletBar prominent />
      </TopBar>

      <main className="max-w-5xl mx-auto px-4 pt-10 pb-16 sm:px-6 sm:pt-14">
        <div className="flex flex-wrap gap-2">
          <span className="inline-flex h-6 items-center rounded-full bg-[#111110] px-2.5 text-[11px] font-medium uppercase tracking-wider text-white">Playground</span>
          <span className="inline-flex h-6 items-center rounded-full px-2.5 text-[11px] font-medium uppercase tracking-wider text-white" style={{ background: 'var(--color-accent)' }}>Sui Stack</span>
        </div>
        <h1 className="display mt-5 max-w-3xl text-[2.4rem] sm:text-[3.5rem] lg:text-[4.5rem]">
          Write it. Run it.<br />Ship it on Sui.
        </h1>
        <p className="mt-5 max-w-xl text-[17px] leading-relaxed" style={{ color: 'var(--color-ink)' }}>
          From a single Move module to a full-stack Sui dApp. Code, test, sync with GitHub, and deploy without leaving your browser.
        </p>
        <p className="mt-4">
          <Link href="/docs" className="text-[15px] font-medium underline underline-offset-4" style={{ color: 'var(--color-accent)' }}>
            Docs
          </Link>
        </p>

        <div className="mt-12 grid gap-4 md:grid-cols-3">
          <section className={`glass relative rounded-[20px] p-5 flex flex-col ${quickStartOpen ? 'z-30' : ''}`}>
            <p className="text-[12px] font-medium" style={{ color: 'var(--color-accent)' }}>01</p>
            <h2 className="display mt-3 text-[28px]">New project</h2>
            <p className="mt-3 text-[14px] leading-relaxed" style={{ color: 'var(--color-ink-subtle)' }}>
              Move, Move + React, Next.js, Astro, Vite or a blank workspace.
            </p>
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="mt-4 inline-flex h-12 w-full items-center justify-center rounded-[12px] px-5 text-[15px] font-medium md:mt-auto md:h-[3.25rem]"
              style={{ background: 'var(--color-ink-strong)', color: 'var(--color-canvas)' }}
            >
              Create a project
            </button>
            <div ref={quickStartRef} className="relative mt-2">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={quickStartOpen}
                aria-controls="quick-start-menu"
                onClick={() => setQuickStartOpen((open) => !open)}
                className="home-secondary flex h-12 w-full items-center justify-between rounded-[12px] px-5 text-[15px] font-medium md:h-[3.25rem]"
              >
                <span>Quick start</span>
                <span aria-hidden="true" className="text-[11px]" style={{ color: 'var(--color-ink-subtle)' }}>{quickStartOpen ? '▲' : '▼'}</span>
              </button>
              {quickStartOpen && (
                <div
                  id="quick-start-menu"
                  role="menu"
                  aria-label="Quick start templates"
                  className="absolute left-0 right-0 top-full z-20 mt-1.5 overflow-hidden rounded-[12px] border p-1.5 shadow-lg"
                  style={{ background: 'linear-gradient(var(--color-surface), var(--color-surface)), var(--color-canvas)', borderColor: 'var(--color-hairline)', backdropFilter: 'blur(22px) saturate(1.6)', WebkitBackdropFilter: 'blur(22px) saturate(1.6)' }}
                >
                  {templateKeys.map((key) => (
                    <button
                      key={key}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setQuickStartOpen(false);
                        startTemplate(key);
                      }}
                      className="flex min-h-11 w-full items-center rounded-[8px] px-3 text-left text-[14px] hover:bg-[var(--color-surface-2)] focus-visible:bg-[var(--color-surface-2)] md:min-h-10"
                      style={{ color: 'var(--color-ink-strong)' }}
                    >
                      {templates[key].name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>

          <section className="glass rounded-[20px] p-5 flex flex-col">
            <p className="text-[12px] font-medium" style={{ color: 'var(--color-accent)' }}>02</p>
            <h2 className="display mt-3 text-[28px]">Import a folder</h2>
            <p className="mt-3 text-[14px] leading-relaxed" style={{ color: 'var(--color-ink-subtle)' }}>
              A Move package, a monorepo or any codebase. Several Move.toml files ask which to open; none opens a workspace.
            </p>
            <label className="home-secondary mt-auto inline-flex h-12 w-full items-center justify-center px-5 rounded-[12px] text-[15px] font-medium cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-[var(--color-accent)] md:h-[4.25rem]">
              Choose folder
              <input
                type="file"
                className="hidden"
                multiple
                onChange={(event) => {
                  void importFolder(event.target.files);
                  event.target.value = '';
                }}
                {...{ webkitdirectory: '', directory: '' }}
              />
            </label>
          </section>

          <section className="glass rounded-[20px] p-5 flex flex-col">
            <p className="text-[12px] font-medium" style={{ color: 'var(--color-accent)' }}>03</p>
            <h2 className="display mt-3 text-[28px]">Import from GitHub</h2>
            <p className="mt-3 text-[14px] leading-relaxed" style={{ color: 'var(--color-ink-subtle)' }}>
              Connect GitHub to pick from your repos, or paste any repo or folder URL.
            </p>
            <div className="mt-4 flex flex-col gap-2">
              {ghClient && ghClient.kind !== 'anonymous' ? (
                <>
                  <button
                    type="button"
                    onClick={() => { setError(''); setRepoPickerOpen(true); }}
                    className="inline-flex h-11 w-full items-center justify-center rounded-[10px] px-4 text-[14px] font-medium md:h-10"
                    style={{ background: 'var(--color-ink-strong)', color: 'var(--color-canvas)' }}
                  >
                    Choose a repository
                  </button>
                  <div className="flex items-center justify-between gap-2 text-[12px]" style={{ color: 'var(--color-ink-subtle)' }}>
                    <span className="truncate">{ghUser ? 'Connected as @' + ghUser.login : 'GitHub connected'}</span>
                    <button type="button" onClick={() => { void disconnectGithub(); }} className="underline hover:opacity-80">
                      Disconnect
                    </button>
                  </div>
                </>
              ) : ghSession && !ghSession.configured ? (
                <p className="text-[12px]" style={{ color: 'var(--color-ink-subtle)' }}>
                  GitHub OAuth is not configured on this server. Paste a public repo URL below.
                </p>
              ) : (
                <a
                  href={'/api/github/auth?returnTo=' + encodeURIComponent('/?import=github')}
                  className="inline-flex h-11 w-full items-center justify-center rounded-[10px] px-4 text-[14px] font-medium md:h-10"
                  style={{ background: 'var(--color-ink-strong)', color: 'var(--color-canvas)' }}
                >
                  Connect GitHub
                </a>
              )}
            </div>
            <div className="my-3 flex items-center gap-2 text-[11px] uppercase tracking-wider" style={{ color: 'var(--color-ink-subtle)' }}>
              <span className="h-px flex-1" style={{ background: 'var(--color-hairline)' }} />
              <span>or paste a link</span>
              <span className="h-px flex-1" style={{ background: 'var(--color-hairline)' }} />
            </div>
            <form className="flex flex-col gap-2" onSubmit={(event) => { event.preventDefault(); void importGithub(); }}>
              <input
                aria-label="GitHub URL"
                value={githubUrl}
                onChange={(event) => setGithubUrl(event.target.value)}
                placeholder="https://github.com/org/repo"
                className="h-10 rounded-[10px] px-3 text-[14px] border"
                style={{ background: 'var(--color-surface)', color: 'var(--color-ink-strong)', borderColor: 'var(--color-hairline)' }}
              />
              <button
                type="submit"
                disabled={busy || !githubUrl.trim()}
                title={!githubUrl.trim() ? 'Paste a GitHub URL first' : undefined}
                className="home-secondary h-11 rounded-[10px] text-[14px] font-medium disabled:cursor-not-allowed disabled:opacity-50 md:h-10"
              >
                {busy ? 'Scanning…' : 'Scan repository'}
              </button>
            </form>
          </section>
        </div>

        <section className="mt-12" aria-labelledby="guides-title">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="guides-title" className="display text-[28px]">Guides</h2>
              <p className="mt-2 max-w-xl text-[14px]" style={{ color: 'var(--color-ink-subtle)' }}>
                Theory from docs.sui.io, then hands-on steps in the editor. Each guide opens as its own project.
              </p>
            </div>
            <p className="text-[12px] tnum" style={{ color: 'var(--color-ink-subtle)' }}>Showing {visibleGuides.length} of {shownGuides.length} guides</p>
          </div>
          <div className="pill-row mt-4" role="tablist" aria-label="Guide categories">
            {[{ id: 'all' as const, label: 'All' }, ...GUIDE_CATEGORIES].map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={guideFilter === item.id}
                onClick={() => { setGuideFilter(item.id); setGuidesExpanded(false); }}
                className="pill"
              >
                {item.label}
                <span className="pill-count tnum" aria-label={tutorialsIn(item.id).length + ' guides'}>{tutorialsIn(item.id).length}</span>
              </button>
            ))}
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" role="tabpanel">
            {visibleGuides.map((tutorial) => (
              <button
                key={tutorial.id}
                type="button"
                onClick={() => startTutorial(tutorial.id)}
                className="guide-card glass rounded-[16px] p-4 text-left"
              >
                <span className="block text-[12px]" style={{ color: 'var(--color-ink-subtle)' }}>{guideMeta(tutorial)}</span>
                <span className="mt-1 block text-[16px] font-medium leading-[22px]" style={{ color: 'var(--color-ink-strong)' }}>{tutorial.title}</span>
                <span className="mt-1 block text-[14px] leading-5" style={{ color: 'var(--color-ink-subtle)' }}>{tutorial.summary}</span>
                <span className="mt-3 flex flex-wrap gap-1">
                  {tutorial.concepts.slice(0, 3).map((concept) => <span key={concept} className="concept-tag">{concept}</span>)}
                </span>
              </button>
            ))}
          </div>
          {canExpandGuides && (
            <div className="mt-4 flex justify-center">
              <button
                type="button"
                aria-expanded={guidesExpanded}
                onClick={() => setGuidesExpanded((open) => !open)}
                className="btn-secondary h-11 sm:h-9 rounded-[10px] px-4 text-[14px] font-medium border"
                style={{ background: 'var(--color-surface)', color: 'var(--color-ink-strong)', borderColor: 'var(--color-hairline)' }}
              >
                {guidesExpanded ? 'Show fewer guides' : `Show all ${shownGuides.length} guides`}
              </button>
            </div>
          )}
        </section>

        {error && <p className="mt-4 text-[14px]" style={{ color: 'var(--color-danger)' }}>{error}</p>}

        {packageChoices.length > 0 && (
          <section className="glass mt-6 rounded-[20px]">
            <h2 className="display px-5 pt-5 text-[28px]">Which package?</h2>
            <div className="mt-3">
              {packageChoices.map((item) => (
                <button
                  key={item.dir || '(root)'}
                  type="button"
                  disabled={busy}
                  onClick={() => { void choosePackage(item.dir); }}
                  className="block w-full border-t px-5 py-3 text-left text-[15px] hover:bg-[var(--color-surface-2)] disabled:opacity-50"
                  style={{ borderColor: 'var(--color-hairline)', color: 'var(--color-ink-strong)' }}
                >
                  {item.dir || item.label}
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="glass mt-12 rounded-[20px]">
          <h2 className="display px-5 pt-5 text-[28px]">Recent</h2>
          {projects.length === 0 ? (
            <p className="px-5 py-4 text-[14px]" style={{ color: 'var(--color-ink-subtle)' }}>Nothing saved in this browser yet.</p>
          ) : (
            <ul className="mt-3">
              {projects.map((project) => (
                <li key={project.id} className="flex flex-col border-t sm:flex-row sm:items-stretch" style={{ borderColor: 'var(--color-hairline)' }}>
                  <button
                    type="button"
                    onClick={() => openProject(project)}
                    className="min-w-0 flex-1 px-5 py-3 text-left hover:bg-[var(--color-surface-2)]"
                  >
                    <span className="block text-[15px]" style={{ color: 'var(--color-ink-strong)' }}>{project.name}</span>
                    <span className="block text-[13px] break-words" style={{ color: 'var(--color-ink-subtle)' }}>
                      {project.origin?.kind === 'github' ? project.origin.git : project.origin?.kind ?? 'local'} · {Object.keys(project.files).length} files
                    </span>
                  </button>
                  <div className="flex gap-1 px-3 pb-3 sm:items-center sm:px-2 sm:pb-0">
                    <button type="button" title="Rename project" onClick={() => { setRenaming(project); setNameDraft(project.name); setRenameError(''); }} className="h-11 rounded-full px-3 text-[13px] hover:bg-[var(--color-surface-2)] sm:h-9" style={{ color: 'var(--color-ink-subtle)' }}>Rename</button>
                    <button type="button" title="Duplicate project" onClick={() => duplicate(project)} className="h-11 rounded-full px-3 text-[13px] hover:bg-[var(--color-surface-2)] sm:h-9" style={{ color: 'var(--color-ink-subtle)' }}>Duplicate</button>
                    <button type="button" title="Remove project" onClick={() => setPendingRemove(project)} className="h-11 rounded-full px-3 text-[13px] hover:bg-[var(--color-surface-2)] sm:h-9" style={{ color: 'var(--color-ink-subtle)' }}>Remove</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      {renaming && (
        <Modal onClose={() => setRenaming(null)} labelledBy="rename-project-title">
          <form onSubmit={(event) => { event.preventDefault(); commitRename(); }}>
            <h2 id="rename-project-title" className="display text-[24px]">Rename project</h2>
            <label htmlFor="rename-project-input" className="mt-4 block text-[12px] font-medium" style={{ color: 'var(--color-ink-subtle)' }}>Project name</label>
            <input
              id="rename-project-input"
              data-autofocus
              aria-label="Project name"
              value={nameDraft}
              onChange={(event) => { setNameDraft(event.target.value); setRenameError(''); }}
              aria-invalid={renameError ? true : undefined}
              className="dialog-field mt-1.5 h-11 w-full rounded-xl px-3 text-[15px]"
            />
            {renameError && <p role="alert" className="mt-2 text-[13px]" style={{ color: 'var(--color-danger)' }}>{renameError}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setRenaming(null)} className="dialog-btn h-11 rounded-full px-4 text-[13px] font-medium sm:h-10">Cancel</button>
              <button type="submit" disabled={!nameDraft.trim()} className="dialog-btn-primary h-11 rounded-full px-4 text-[13px] font-semibold disabled:opacity-50 sm:h-10">Save</button>
            </div>
          </form>
        </Modal>
      )}

      {creating && <NewProjectDialog onCreate={createFromStarter} onClose={() => setCreating(false)} />}

      {repoPickerOpen && ghClient && ghClient.kind !== 'anonymous' && (
        <GitHubRepoPickerDialog
          client={ghClient}
          user={ghUser}
          reconnectHref={'/api/github/auth?returnTo=' + encodeURIComponent('/?import=github')}
          onScanned={(scanned, client) => {
            setRepoPickerOpen(false);
            setScan({ scan: scanned, client });
          }}
          onClose={() => setRepoPickerOpen(false)}
        />
      )}

      {scan && (
        <ImportDialog scan={scan.scan} client={scan.client} onImported={finishImport} onClose={() => setScan(null)} />
      )}

      {pendingRemove && (
        <Modal onClose={() => setPendingRemove(null)} labelledBy="remove-project-title">
          <h2 id="remove-project-title" className="display text-[24px] break-words">
            Remove {pendingRemove.name} from this browser?
          </h2>
          <p className="mt-3 text-[14px] leading-relaxed" style={{ color: 'var(--color-ink)' }}>
            This deletes the saved copy. The repository stays where it is.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button data-autofocus type="button" onClick={() => setPendingRemove(null)} className="dialog-btn h-11 rounded-full px-4 text-[13px] font-medium sm:h-10">
              Cancel
            </button>
            <button type="button" onClick={confirmRemove} className="dialog-btn-danger h-11 rounded-full px-4 text-[13px] font-semibold sm:h-10">
              Remove
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
