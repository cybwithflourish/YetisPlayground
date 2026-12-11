// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';

const WalletBar = dynamic(() => import('@/components/WalletBar'), { ssr: false });
import { downloadGitHubPackage, scanGitHubRepo, type GitHubScan } from '@/lib/github';
import {
  detectMovePackages,
  ignoredImportPath,
  packageFiles,
  packageNameFromToml,
  stripSingleRoot,
  type PackageCandidate,
} from '@/lib/packages';
import { createProject, createProjectFromFiles, duplicateProject, loadProjects, mergeProject, removeProject, saveProjects, withProjectName } from '@/lib/storage';
import { templates } from '@/lib/templates';
import { tutorials } from '@/lib/tutorials';
import type { FileMap, Project } from '@/lib/types';
import TopBar from '@/components/TopBar';

type Picker =
  | { source: 'github'; scan: GitHubScan }
  | { source: 'folder'; files: FileMap; packages: PackageCandidate[] };

export default function HomeScreen() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [githubUrl, setGithubUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [picker, setPicker] = useState<Picker | null>(null);
  const [pendingRemove, setPendingRemove] = useState<Project | null>(null);
  const [renaming, setRenaming] = useState<Project | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const cancelRemoveRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setProjects(loadProjects());
  }, []);

  useEffect(() => {
    if (!pendingRemove) return;
    cancelRemoveRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPendingRemove(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pendingRemove]);

  const openProject = (project: Project) => {
    const next = mergeProject(loadProjects(), { ...project, lastEdited: Date.now() });
    saveProjects(next);
    setProjects(next);
    router.push(`/p/${project.id}`);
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
      setError(nextProject);
      return;
    }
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
      if (picker.source === 'github') {
        const imported = await downloadGitHubPackage(picker.scan, dir);
        openProject(createProjectFromFiles(imported.name, imported.files, imported.origin));
        return;
      }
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
    try {
      const scan = await scanGitHubRepo(githubUrl);
      if (scan.selectedDir !== undefined) {
        const imported = await downloadGitHubPackage(scan, scan.selectedDir);
        openProject(createProjectFromFiles(imported.name, imported.files, imported.origin));
        return;
      }
      setPicker({ source: 'github', scan });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const importFolder = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setBusy(true);
    setError('');
    setPicker(null);
    try {
      const raw: FileMap = {};
      for (const file of list) {
        const path = file.webkitRelativePath || file.name;
        if (ignoredImportPath(path) || file.size > 500_000) continue;
        raw[path] = await file.text();
      }
      const files = stripSingleRoot(raw);
      const packages = detectMovePackages(Object.keys(files));
      if (packages.length === 0) {
        setError('No Move.toml was found in that folder.');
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

  const packageChoices = picker?.source === 'github' ? picker.scan.packages : picker?.packages ?? [];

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
          <span className="inline-flex h-6 items-center rounded-full px-2.5 text-[11px] font-medium uppercase tracking-wider text-white" style={{ background: 'var(--color-accent)' }}>Sui Move</span>
        </div>
        <h1 className="display mt-5 max-w-3xl text-[2.4rem] sm:text-[3.5rem] lg:text-[4.5rem]">
          Write the package.<br />Deploy the package.
        </h1>
        <p className="mt-5 max-w-xl text-[17px] leading-relaxed" style={{ color: 'var(--color-ink)' }}>
          A Sui Move package, built and deployed from the browser. Connect a wallet, or import a key, when you want to publish.
        </p>

        <div className="mt-12 grid gap-4 md:grid-cols-3">
          <section className="glass rounded-[20px] p-5">
            <p className="text-[12px] font-medium" style={{ color: 'var(--color-accent)' }}>01</p>
            <h2 className="display mt-3 text-[28px]">New project</h2>
            <div className="mt-4 flex flex-col">
              {(Object.keys(templates) as (keyof typeof templates)[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => startTemplate(key)}
                  className="border-t py-3 text-left text-[15px] hover:bg-[var(--color-surface-2)]"
                  style={{ borderColor: 'var(--color-hairline)', color: 'var(--color-ink-strong)' }}
                >
                  {templates[key].name}
                </button>
              ))}
            </div>
          </section>

          <section className="glass rounded-[20px] p-5 flex flex-col">
            <p className="text-[12px] font-medium" style={{ color: 'var(--color-accent)' }}>02</p>
            <h2 className="display mt-3 text-[28px]">Import a folder</h2>
            <p className="mt-3 text-[14px] leading-relaxed" style={{ color: 'var(--color-ink-subtle)' }}>
              Drop a package or a monorepo. If several Move.toml files are inside, you pick one.
            </p>
            <label className="mt-auto inline-flex h-10 w-fit items-center px-4 rounded-[10px] text-[14px] font-medium cursor-pointer" style={{ background: 'var(--color-ink-strong)', color: 'var(--color-canvas)' }}>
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
              A repo URL, or a folder URL. A monorepo asks which Move package to open.
            </p>
            <form className="mt-4 flex flex-col gap-2" onSubmit={(event) => { event.preventDefault(); void importGithub(); }}>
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
                className="h-10 rounded-[10px] text-[14px] font-semibold disabled:opacity-50"
                style={{ background: 'var(--color-accent)', color: 'var(--color-accent-ink)' }}
              >
                {busy ? 'Looking…' : 'Find Move packages'}
              </button>
            </form>
          </section>
        </div>

        <section className="mt-12">
          <h2 className="display text-[28px]">Tutorials</h2>
          <p className="mt-2 max-w-xl text-[14px]" style={{ color: 'var(--color-ink-subtle)' }}>
            Short paths through a package. Each one opens in the editor with a step guide.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {tutorials.map((tutorial, index) => (
              <button
                key={tutorial.id}
                type="button"
                onClick={() => startTutorial(tutorial.id)}
                className="glass rounded-[20px] p-5 text-left"
              >
                <p className="text-[12px] font-medium" style={{ color: 'var(--color-accent)' }}>{String(index + 1).padStart(2, '0')}</p>
                <h3 className="display mt-2 text-[24px]">{tutorial.title}</h3>
                <p className="mt-2 text-[14px] leading-relaxed" style={{ color: 'var(--color-ink-subtle)' }}>{tutorial.summary}</p>
              </button>
            ))}
          </div>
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
                    <button type="button" title="Rename project" onClick={() => { setRenaming(project); setNameDraft(project.name); }} className="h-11 rounded-full px-3 text-[13px] hover:bg-[var(--color-surface-2)] sm:h-9" style={{ color: 'var(--color-ink-subtle)' }}>Rename</button>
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
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4" style={{ background: 'rgb(0 0 0 / 0.45)' }} onClick={() => setRenaming(null)}>
          <form
            className="glass w-full max-w-sm rounded-[20px] p-5"
            onClick={(event) => event.stopPropagation()}
            onSubmit={(event) => { event.preventDefault(); commitRename(); }}
          >
            <h2 className="display text-[24px]">Rename project</h2>
            <input aria-label="Project name" value={nameDraft} onChange={(event) => setNameDraft(event.target.value)} className="mt-4 h-11 w-full rounded-xl border px-3" style={{ background: 'var(--color-surface)', borderColor: 'var(--color-hairline)', color: 'var(--color-ink-strong)' }} />
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setRenaming(null)} className="h-11 rounded-full px-3.5 text-[13px] md:h-9" style={{ background: 'var(--color-surface-2)' }}>Cancel</button>
              <button type="submit" className="h-11 rounded-full px-3.5 text-[13px] font-semibold md:h-9" style={{ background: 'var(--color-ink-strong)', color: 'var(--color-canvas)' }}>Save</button>
            </div>
          </form>
        </div>
      )}

      {pendingRemove && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center px-4"
          style={{ background: 'rgb(0 0 0 / 0.45)' }}
          onClick={() => setPendingRemove(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="remove-project-title"
            className="glass w-full max-w-sm rounded-[20px] p-5"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="remove-project-title" className="display text-[24px]">
              Remove {pendingRemove.name} from this browser?
            </h2>
            <p className="mt-2 text-[14px] leading-relaxed" style={{ color: 'var(--color-ink)' }}>
              This deletes the saved copy. The repository stays where it is.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                ref={cancelRemoveRef}
                type="button"
                onClick={() => setPendingRemove(null)}
                className="h-9 rounded-full px-3.5 text-[13px]"
                style={{ background: 'var(--color-surface-2)', color: 'var(--color-ink-strong)' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmRemove}
                className="h-9 rounded-full px-3.5 text-[13px] font-semibold"
                style={{ background: 'var(--color-ink-strong)', color: 'var(--color-canvas)' }}
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
