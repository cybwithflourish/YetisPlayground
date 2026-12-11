// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useCurrentAccount, useDAppKit } from '@mysten/dapp-kit-react';
import EditorGrid from '@/components/EditorGrid';
import FileTree from '@/components/FileTree';
import RepoAvatar from '@/components/RepoAvatar';
import Sash from '@/components/Sash';
import TopBar from '@/components/TopBar';
import { useSessionSigner } from '@/components/SessionSigner';
import { useActiveNetwork } from '@/components/useActiveNetwork';
import { compilePackage } from '@/lib/compiler';
import { activateTab, closeTab, moveTab, openFile, paneFile, placeTab, renameLayoutPaths, restoreLayout, setSplitRatio, singlePane, type EditorNode } from '@/lib/editor-layout';
import { diagnosticLocation, parseMoveDiagnostics, type MoveDiagnostic } from '@/lib/move-diagnostics';
import { buildPublishTransaction, explorerObjectUrl, explorerTxUrl, readDeployOutcome } from '@/lib/deploy';
import { shortAddress } from '@/lib/packages';
import { addFolder, cleanFilePath, deleteFolder, duplicatePath, movedPath, renameTree } from '@/lib/project-files';
import { savePackageToDisk } from '@/lib/save-package';

const SKIP_FILE_DELETE = 'yeti-playground-skip-file-delete';
import { getProject, loadProjects, mergeProject, saveProjects } from '@/lib/storage';
import type { CompileResult, Project } from '@/lib/types';

const WalletBar = dynamic(() => import('@/components/WalletBar'), { ssr: false });

const PANEL_KEY = 'yeti-playground-panels';
const FILES_DEFAULT = 240;
const OUTPUT_DEFAULT = 192;

function readPanels() {
  if (typeof window === 'undefined') return { files: FILES_DEFAULT, output: OUTPUT_DEFAULT };
  try {
    const raw = localStorage.getItem(PANEL_KEY);
    const parsed = raw ? JSON.parse(raw) as { files?: number; output?: number } : {};
    const files = Number(parsed.files);
    const output = Number(parsed.output);
    return {
      files: Number.isFinite(files) ? Math.min(640, Math.max(160, files)) : FILES_DEFAULT,
      output: Number.isFinite(output) ? Math.min(720, Math.max(96, output)) : OUTPUT_DEFAULT,
    };
  } catch {
    return { files: FILES_DEFAULT, output: OUTPUT_DEFAULT };
  }
}

export default function Playground({ projectId }: { projectId: string }) {
  const dAppKit = useDAppKit();
  const network = useActiveNetwork();
  const account = useCurrentAccount();
  const session = useSessionSigner();
  const [project, setProject] = useState<Project | null | undefined>(undefined);
  const [currentFile, setCurrentFile] = useState('');
  const [layout, setLayout] = useState<EditorNode>(() => singlePane(''));
  const [activePane, setActivePane] = useState('pane-1');
  const [wide, setWide] = useState(true);
  const [output, setOutput] = useState('Ready.');
  const [diagnostics, setDiagnostics] = useState<MoveDiagnostic[]>([]);
  const [reveal, setReveal] = useState<{ file: string; line: number; column: number; id: number } | null>(null);
  const [links, setLinks] = useState<{ digest?: string; packageId?: string } | null>(null);
  const [building, setBuilding] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [mainnetArmed, setMainnetArmed] = useState(false);
  const [built, setBuilt] = useState<{ network: typeof network; result: CompileResult } | null>(null);
  const [filesOpen, setFilesOpen] = useState(true);
  const [outputOpen, setOutputOpen] = useState(true);
  const [filesWidth, setFilesWidth] = useState(FILES_DEFAULT);
  const [outputHeight, setOutputHeight] = useState(OUTPUT_DEFAULT);
  const [pendingDelete, setPendingDelete] = useState<{ path: string; folder: boolean } | null>(null);
  const [skipDeletePrompt, setSkipDeletePrompt] = useState(false);
  const cancelDeleteRef = useRef<HTMLButtonElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const columnRef = useRef<HTMLDivElement>(null);
  const filesWidthRef = useRef(FILES_DEFAULT);
  const outputHeightRef = useRef(OUTPUT_DEFAULT);
  const layoutRef = useRef<EditorNode>(singlePane(''));
  const activePaneRef = useRef('pane-1');
  const projectRef = useRef<Project | null>(null);
  const wideRef = useRef(true);

  useEffect(() => {
    const loaded = loadProjects();
    const found = loaded.find((item) => item.id === projectId) ?? getProject(projectId);
    setProject(found ?? null);
    projectRef.current = found;
    if (!found) return;
    const restored = restoreLayout(found.editorLayout, Object.keys(found.files), found.activeFile, found.activePane);
    layoutRef.current = restored.layout;
    activePaneRef.current = restored.activeId;
    setLayout(restored.layout);
    setActivePane(restored.activeId);
    setCurrentFile(restored.file);
  }, [projectId]);

  useEffect(() => {
    setMainnetArmed(false);
  }, [network]);

  useEffect(() => {
    if (!pendingDelete) return;
    cancelDeleteRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPendingDelete(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pendingDelete]);

  useEffect(() => {
    const saved = readPanels();
    filesWidthRef.current = saved.files;
    outputHeightRef.current = saved.output;
    setFilesWidth(saved.files);
    setOutputHeight(saved.output);
  }, []);

  const savePanels = (files: number, output: number) => {
    localStorage.setItem(PANEL_KEY, JSON.stringify({ files, output }));
  };

  const resizeFiles = (delta: number) => {
    const next = filesWidthRef.current + delta;
    if (next < 120) {
      setFilesOpen(false);
      return;
    }
    const max = Math.max(320, (frameRef.current?.clientWidth ?? 900) / 2);
    const clamped = Math.min(max, Math.max(160, next));
    filesWidthRef.current = clamped;
    setFilesWidth(clamped);
    savePanels(clamped, outputHeightRef.current);
  };

  const resizeOutput = (deltaY: number) => {
    const next = outputHeightRef.current - deltaY;
    if (next < 72) {
      setOutputOpen(false);
      return;
    }
    const max = Math.max(180, (columnRef.current?.clientHeight ?? 640) * 0.72);
    const clamped = Math.min(max, Math.max(96, next));
    outputHeightRef.current = clamped;
    setOutputHeight(clamped);
    savePanels(filesWidthRef.current, clamped);
  };

  const resetFiles = () => {
    filesWidthRef.current = FILES_DEFAULT;
    setFilesWidth(FILES_DEFAULT);
    savePanels(FILES_DEFAULT, outputHeightRef.current);
  };

  const resetOutput = () => {
    outputHeightRef.current = OUTPUT_DEFAULT;
    setOutputHeight(OUTPUT_DEFAULT);
    savePanels(filesWidthRef.current, OUTPUT_DEFAULT);
  };

  useEffect(() => {
    if (window.matchMedia('(max-width: 767px)').matches) setFilesOpen(false);
    const media = window.matchMedia('(min-width: 768px)');
    const apply = () => {
      wideRef.current = media.matches;
      setWide(media.matches);
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, []);

  const remember = (next: Project) => {
    const saved: Project = {
      ...next,
      editorLayout: layoutRef.current,
      activePane: activePaneRef.current,
      activeFile: paneFile(layoutRef.current, activePaneRef.current) || next.activeFile,
    };
    projectRef.current = saved;
    setProject(saved);
    saveProjects(mergeProject(loadProjects(), saved));
  };

  const commitLayout = (nextLayout: EditorNode, activeId: string) => {
    layoutRef.current = nextLayout;
    activePaneRef.current = activeId;
    setLayout(nextLayout);
    setActivePane(activeId);
    setCurrentFile(paneFile(nextLayout, activeId));
    const current = projectRef.current;
    if (!current) return;
    remember({ ...current });
  };

  const selectFile = (path: string) => {
    if (window.matchMedia('(max-width: 767px)').matches) setFilesOpen(false);
    const opened = openFile(layoutRef.current, activePaneRef.current, path, 'center', crypto.randomUUID());
    commitLayout(opened.layout, opened.activeId);
  };

  const addFile = (raw: string) => {
    const path = cleanFilePath(raw);
    if (!path) return 'Use a file name like sources/coin.move.';
    const current = projectRef.current;
    if (!current) return;
    if (current.files[path] !== undefined) return 'That file is already in the project.';
    remember({
      ...current,
      files: { ...current.files, [path]: '' },
      lastEdited: Date.now(),
    });
    selectFile(path);
  };

  const createFolder = (raw: string) => {
    const current = projectRef.current;
    if (!current) return;
    const result = addFolder(current.folders ?? [], current.files, raw);
    if (typeof result === 'string') return result;
    remember({ ...current, folders: result.folders, lastEdited: Date.now() });
  };

  const renameEntry = (from: string, raw: string) => {
    const current = projectRef.current;
    if (!current) return;
    const result = renameTree(current.files, current.folders ?? [], from, raw);
    if (typeof result === 'string') return result;
    if (result.renames.size) {
      layoutRef.current = renameLayoutPaths(layoutRef.current, result.renames);
      setLayout(layoutRef.current);
      setCurrentFile(paneFile(layoutRef.current, activePaneRef.current));
      setBuilt(null);
    }
    remember({ ...current, files: result.files, folders: result.folders, lastEdited: Date.now() });
  };

  const duplicateFile = (path: string) => {
    const current = projectRef.current;
    if (!current) return;
    const next = duplicatePath(current.files, path);
    if (!next) return;
    remember({
      ...current,
      files: { ...current.files, [next]: current.files[path] },
      lastEdited: Date.now(),
    });
    selectFile(next);
  };

  const moveEntry = (from: string, folder: string) => {
    const next = movedPath(from, folder);
    if (next === from) return;
    const error = renameEntry(from, next);
    if (error) setOutput(error);
  };

  const savePackage = async () => {
    const current = projectRef.current;
    if (!current) return;
    try {
      setOutput(await savePackageToDisk(current.name, current.files, current.folders ?? []));
    } catch (error) {
      setOutput(error instanceof Error ? error.message : 'The package could not be saved.');
    }
  };

  const removeFile = (path: string) => {
    const current = projectRef.current;
    if (!current || current.files[path] === undefined) return;
    const files = { ...current.files };
    delete files[path];
    const restored = restoreLayout(layoutRef.current, Object.keys(files), currentFile, activePaneRef.current);
    layoutRef.current = restored.layout;
    activePaneRef.current = restored.activeId;
    setLayout(restored.layout);
    setActivePane(restored.activeId);
    setCurrentFile(restored.file);
    setBuilt(null);
    remember({ ...current, files, lastEdited: Date.now() });
  };

  const removeFolder = (path: string) => {
    const current = projectRef.current;
    if (!current) return;
    const result = deleteFolder(current.files, current.folders ?? [], path);
    const restored = restoreLayout(layoutRef.current, Object.keys(result.files), currentFile, activePaneRef.current);
    layoutRef.current = restored.layout;
    activePaneRef.current = restored.activeId;
    setLayout(restored.layout);
    setActivePane(restored.activeId);
    setCurrentFile(restored.file);
    setBuilt(null);
    remember({ ...current, files: result.files, folders: result.folders, lastEdited: Date.now() });
  };

  const requestDelete = (path: string, folder = false) => {
    if (window.localStorage.getItem(SKIP_FILE_DELETE) === '1') {
      if (folder) removeFolder(path);
      else removeFile(path);
      return;
    }
    setSkipDeletePrompt(false);
    setPendingDelete({ path, folder });
  };

  const confirmDelete = () => {
    if (!pendingDelete) return;
    if (skipDeletePrompt) window.localStorage.setItem(SKIP_FILE_DELETE, '1');
    if (pendingDelete.folder) removeFolder(pendingDelete.path);
    else removeFile(pendingDelete.path);
    setPendingDelete(null);
  };

  const updateFile = (path: string, content: string | undefined) => {
    const current = projectRef.current;
    if (!current || content === undefined || current.files[path] === content) return;
    setBuilt(null);
    remember({
      ...current,
      files: { ...current.files, [path]: content },
      lastEdited: Date.now(),
    });
  };

  const handleBuild = async () => {
    if (!project) return;
    setBuilding(true);
    setLinks(null);
    setOutput(`Building for ${network}…`);
    const result = await compilePackage(project.files, { network, origin: project.origin });
    const report = result.diagnostics.join('\n');
    setBuilt(result.success ? { network, result } : null);
    setDiagnostics(parseMoveDiagnostics(report));
    setOutput(report);
    setBuilding(false);
  };

  const handleDeploy = async () => {
    if (!project || !built?.result.modules || !built.result.dependencies) {
      setOutput('Build the package before deploying.');
      return;
    }
    if (built.network !== network) {
      setOutput(`This build is for ${built.network}. Build again for ${network} before deploying.`);
      return;
    }
    const sender = session.address ?? account?.address;
    if (!sender) {
      setOutput('Connect a wallet or import a private key to deploy.');
      return;
    }
    if (network === 'mainnet' && !mainnetArmed) {
      setMainnetArmed(true);
      setOutput('Mainnet deploy spends real SUI. Click Deploy again to confirm.');
      return;
    }

    setMainnetArmed(false);
    setDeploying(true);
    setLinks(null);
    const via = session.address ? `imported key ${shortAddress(session.address)}` : `wallet ${shortAddress(sender)}`;
    setOutput(`Deploying to ${network} with ${via}…`);
    try {
      const transaction = buildPublishTransaction({
        modules: built.result.modules,
        dependencies: built.result.dependencies,
        sender,
      });
      const result = session.keypair
        ? await dAppKit.getClient(network).signAndExecuteTransaction({
          signer: session.keypair,
          transaction,
          include: { effects: true },
        })
        : await dAppKit.signAndExecuteTransaction({ transaction, network });
      const outcome = readDeployOutcome(result);
      if (!outcome.ok) {
        setOutput(outcome.error);
        return;
      }
      setLinks({ digest: outcome.digest, packageId: outcome.packageId });
      setOutput([
        `Deployed to ${network}`,
        outcome.packageId ? `Package ${outcome.packageId}` : 'Package id was not in the effects',
        `Digest ${outcome.digest}`,
      ].join('\n'));
    } catch (err) {
      setOutput(err instanceof Error ? err.message : String(err));
    } finally {
      setDeploying(false);
    }
  };

  if (project === undefined) {
    return <div className="min-h-screen" style={{ background: 'var(--color-canvas)' }} />;
  }

  if (!project) {
    return (
      <div className="min-h-screen p-8" style={{ background: 'var(--color-canvas)', color: 'var(--color-ink)' }}>
        <p>This project is not saved in this browser.</p>
        <Link href="/" className="underline">Back home</Link>
      </div>
    );
  }

  const openDiagnostic = (file: string, line: number, column: number) => {
    if (project.files[file] === undefined) return;
    selectFile(file);
    setReveal({ file, line, column, id: Date.now() });
    setOutputOpen(true);
  };

  const problemFiles = new Set(diagnostics.filter((item) => item.severity === 'error' && item.file).map((item) => item.file as string));
  const errorCount = diagnostics.filter((item) => item.severity === 'error').length;
  const deployLabel = deploying ? 'Deploying…' : mainnetArmed ? 'Confirm mainnet deploy' : 'Deploy';

  return (
    <div className="flex h-dvh flex-col pb-3" style={{ background: 'transparent', color: 'var(--color-ink)' }}>
      <TopBar leading={
        <span className="flex min-w-0 max-w-[46vw] items-center gap-2 sm:max-w-[18rem]">
          <span className="truncate text-[13px] text-white/70">{project.name}</span>
          <RepoAvatar origin={project.origin} />
        </span>
      }>
        <button
          type="button"
          className="h-9 px-3 rounded-full text-[13px] bg-white/10 text-white md:hidden"
          onClick={() => setFilesOpen((open) => !open)}
        >
          Files
        </button>
        <WalletBar />
        <button
          type="button"
          onClick={() => { void handleBuild(); }}
          disabled={building || deploying}
          className="h-9 px-3.5 rounded-full text-[13px] font-semibold bg-white/10 text-white disabled:opacity-50"
        >
          {building ? 'Building…' : 'Build'}
        </button>
        <button
          type="button"
          onClick={() => { void handleDeploy(); }}
          disabled={building || deploying}
          className="h-9 px-3.5 rounded-full text-[13px] font-semibold disabled:opacity-50"
          style={{ background: 'var(--color-accent)', color: 'var(--color-accent-ink)' }}
        >
          {deployLabel}
        </button>
      </TopBar>

      <div ref={frameRef} className="glass relative mx-3 mt-3 flex min-h-0 flex-1 overflow-hidden rounded-[20px] sm:mx-4">
        {filesOpen && (
          <button type="button" aria-label="Hide files" className="absolute inset-0 z-10 bg-black/35 md:hidden" onClick={() => setFilesOpen(false)} />
        )}
        <aside
          className={`${filesOpen ? 'absolute inset-y-0 left-0 z-20 flex w-[min(18rem,88vw)]' : 'hidden'} md:static md:z-auto md:flex md:w-[var(--files-w)] shrink-0 flex-col border-r`}
          style={{ '--files-w': filesOpen ? `${filesWidth}px` : '2.25rem', background: 'var(--color-surface)', borderColor: 'var(--color-hairline)' } as React.CSSProperties}
        >
          {filesOpen ? (
            <FileTree
              files={Object.keys(project.files)}
              folders={project.folders}
              current={currentFile}
              onSelect={selectFile}
              onCreate={addFile}
              onCreateFolder={createFolder}
              onRename={renameEntry}
              onDuplicate={duplicateFile}
              onMove={moveEntry}
              onDelete={requestDelete}
              onDownload={() => { void savePackage(); }}
              onCollapse={() => setFilesOpen(false)}
              problems={problemFiles}
            />
          ) : (
            <button
              type="button"
              aria-label="Show files"
              onClick={() => setFilesOpen(true)}
              className="flex-1 flex items-start justify-center pt-3"
              style={{ color: 'var(--color-ink-subtle)' }}
            >
              <span className="text-[11px] font-medium uppercase tracking-wider" style={{ writingMode: 'vertical-rl' }}>
                Files
              </span>
            </button>
          )}
        </aside>
        {filesOpen && <Sash axis="x" label="Resize files" onMove={resizeFiles} onReset={resetFiles} />}

        <div ref={columnRef} className="flex-1 flex flex-col min-w-0">
          <div className="flex min-h-0 flex-1" style={{ borderColor: 'var(--color-hairline)' }}>
            <EditorGrid
              node={layout}
              wide={wide}
              activeId={activePane}
              files={project.files}
              diagnostics={diagnostics}
              reveal={reveal}
              onFocus={(paneId) => commitLayout(layoutRef.current, paneId)}
              onActivate={(paneId, file) => commitLayout(activateTab(layoutRef.current, paneId, file), paneId)}
              onChange={updateFile}
              onCloseTab={(paneId, file) => {
                const closed = closeTab(layoutRef.current, paneId, file);
                commitLayout(closed.layout, closed.activeId);
              }}
              onDropFile={(paneId, edge, file) => {
                if (project.files[file] === undefined) return;
                const opened = openFile(layoutRef.current, paneId, file, wide ? edge : 'center', crypto.randomUUID());
                commitLayout(opened.layout, opened.activeId);
                if (!wide) setFilesOpen(false);
              }}
              onMoveTab={(fromId, file, toId, edge) => {
                const moved = moveTab(layoutRef.current, fromId, file, toId, edge, crypto.randomUUID());
                commitLayout(moved.layout, moved.activeId);
              }}
              onPlaceTab={(fromId, file, toId, beforeFile) => {
                const placed = placeTab(layoutRef.current, fromId, file, toId, beforeFile);
                commitLayout(placed.layout, placed.activeId);
              }}
              onRatio={(splitId, ratio) => {
                layoutRef.current = setSplitRatio(layoutRef.current, splitId, ratio);
                setLayout(layoutRef.current);
                if (projectRef.current) remember({ ...projectRef.current });
              }}
            />
          </div>
          {outputOpen && <Sash axis="y" label="Resize output" onMove={resizeOutput} onReset={resetOutput} />}
          <div className="flex flex-col shrink-0 border-t min-h-0" style={{ background: 'var(--color-surface)', borderColor: 'var(--color-hairline)', height: outputOpen ? outputHeight : undefined }}>
            <div className="flex items-center gap-3 px-4 py-2 min-w-0">
              <button
                type="button"
                onClick={() => setOutputOpen((open) => !open)}
                className="flex min-w-0 items-center gap-2 text-[13px]"
                style={{ color: 'var(--color-ink-subtle)' }}
                aria-expanded={outputOpen}
              >
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style={{ transform: outputOpen ? 'rotate(90deg)' : undefined }}>
                  <path d="M4 2.2 L8 6 L4 9.8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                Output
                {errorCount > 0 ? <span style={{ color: 'var(--color-danger)' }}>{` · ${errorCount} error${errorCount === 1 ? '' : 's'}`}</span> : ''}
                {session.address ? ` · Imported key ${shortAddress(session.address)}` : account ? ` · ${shortAddress(account.address)}` : ''}
              </button>
            </div>
            {outputOpen && (
              <pre className="flex-1 overflow-auto px-4 pb-4 text-[12px] whitespace-pre-wrap" style={{ fontFamily: 'var(--font-mono)' }}>
                {output.split('\n').map((line, index) => {
                  const location = diagnosticLocation(line);
                  if (!location || project.files[location.file] === undefined) {
                    return <div key={index}>{line || ' '}</div>;
                  }
                  return (
                    <button
                      key={index}
                      type="button"
                      className="block w-full text-left underline"
                      style={{ color: 'var(--color-accent-soft)' }}
                      onClick={() => openDiagnostic(location.file, location.line, location.column)}
                    >
                      {line}
                    </button>
                  );
                })}
              </pre>
            )}
            {outputOpen && links && (
              <p className="px-4 pb-3 text-[12px] flex gap-4">
                {links.digest && <a className="underline" href={explorerTxUrl(network, links.digest)} target="_blank" rel="noreferrer">Transaction</a>}
                {links.packageId && <a className="underline" href={explorerObjectUrl(network, links.packageId)} target="_blank" rel="noreferrer">Package</a>}
              </p>
            )}
          </div>
        </div>
      </div>
      {pendingDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center px-4"
          style={{ background: 'rgb(0 0 0 / 0.62)' }}
          onClick={() => setPendingDelete(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-file-title"
            className="w-full max-w-sm rounded-[20px] border p-5"
            style={{ background: 'var(--color-canvas)', borderColor: 'var(--color-hairline)', boxShadow: '0 18px 48px rgb(0 0 0 / 0.45)' }}
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="delete-file-title" className="display text-[24px]">Delete {pendingDelete.path.split('/').pop()}?</h2>
            <p className="mt-2 text-[14px] leading-relaxed" style={{ color: 'var(--color-ink)' }}>
              {pendingDelete.folder
                ? `This removes ${pendingDelete.path} and every file inside it from the saved project in this browser.`
                : `This removes ${pendingDelete.path} from the saved project in this browser.`}
            </p>
            <label className="mt-4 flex items-center gap-2 text-[13px]" style={{ color: 'var(--color-ink-subtle)' }}>
              <input
                type="checkbox"
                checked={skipDeletePrompt}
                onChange={(event) => setSkipDeletePrompt(event.target.checked)}
              />
              Don&apos;t ask again
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <button
                ref={cancelDeleteRef}
                type="button"
                onClick={() => setPendingDelete(null)}
                className="h-9 rounded-full px-3.5 text-[13px]"
                style={{ background: 'var(--color-surface-2)', color: 'var(--color-ink-strong)' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                className="h-9 rounded-full px-3.5 text-[13px] font-semibold"
                style={{ background: 'var(--color-ink-strong)', color: 'var(--color-canvas)' }}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
