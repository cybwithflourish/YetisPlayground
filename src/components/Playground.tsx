// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCurrentAccount, useDAppKit } from '@mysten/dapp-kit-react';
import EditorGrid from '@/components/EditorGrid';
import FileTree from '@/components/FileTree';
import GitPanel from '@/components/GitPanel';
import InteractPanel from '@/components/InteractPanel';
import Modal from '@/components/Modal';
import PreviewPane from '@/components/PreviewPane';
import RepoAvatar from '@/components/RepoAvatar';
import Sash from '@/components/Sash';
import TopBar from '@/components/TopBar';
import TutorialGuide, { type GuideCheck } from '@/components/TutorialGuide';
import { useSessionSigner } from '@/components/SessionSigner';
import { useActiveNetwork } from '@/components/useActiveNetwork';
import { requestBalanceRefresh } from '@/lib/balance-refresh';
import { compilePackage } from '@/lib/compiler';
import { activateTab, closeTab, moveTab, openFile, paneFile, placeTab, renameLayoutPaths, restoreLayout, setSplitRatio, singlePane, type EditorNode } from '@/lib/editor-layout';
import { diagnosticLocation, parseMoveDiagnostics, type MoveDiagnostic } from '@/lib/move-diagnostics';
import { buildPublishTransaction, explorerObjectUrl, explorerTxUrl, readDeployOutcome } from '@/lib/deploy';
import { readDeployments, rememberDeployment, saveDeployments } from '@/lib/deployments';
import { packageModules, readExecution } from '@/lib/interact';
import { RPC_URLS, apiRouteFiles, frontendEntry, generateBindings, namedObjects, readStoredEnv, summarizeTsTests, tsTestFiles, writeStoredEnv, type FullStackEnv } from '@/lib/fullstack';
import { Transaction } from '@mysten/sui/transactions';
import { findMoveTests, localTestCommand } from '@/lib/move-tests';
import { runMoveTests } from '@/lib/move-runner';
import { shortAddress } from '@/lib/packages';
import { addFolder, cleanFilePath, deleteFolder, duplicatePath, movedPath, renameTree } from '@/lib/project-files';
import { savePackageToDisk } from '@/lib/save-package';
import { encodeShare, sharePath } from '@/lib/share';

const SKIP_FILE_DELETE = 'yeti-playground-skip-file-delete';
import { createProjectFromFiles, duplicateProject, getProject, initStorage, loadProjects, mergeProject, saveProjects, withProjectName } from '@/lib/storage';
import { hasMovePackage, isWorkspace, mapDiagnosticsToProject, moveBuildFiles, projectPathFromPackage } from '@/lib/workspace';
import { projectChanges } from '@/lib/git-sync';
import { planGuideApply } from '@/lib/guide-apply';
import { needsNode, openRunner, runnerUrl, type RunnerSession } from '@/lib/runner-bridge';
import { tutorialById, type TutorialAction } from '@/lib/tutorials';
import type { CompileResult, FileMap, Project } from '@/lib/types';

const WalletBar = dynamic(() => import('@/components/WalletBar'), { ssr: false });

const PANEL_KEY = 'yeti-playground-panels';
const FILES_DEFAULT = 240;
const OUTPUT_DEFAULT = 192;
const GUIDE_KEY = 'yeti-playground-guide-w';
const GUIDE_DEFAULT = 340;
const INTERACT_DEFAULT = 420;
const PREVIEW_DEFAULT = 440;

/** Projects with a frontend, API routes, TS tests or generated bindings get bindings and an env after deploy. */
function usesScripts(files: FileMap): boolean {
  return Boolean(frontendEntry(files)) || apiRouteFiles(files).length > 0 || tsTestFiles(files).length > 0 || Object.keys(files).some((path) => path.startsWith('generated/'));
}

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

function stripAnsi(text: string): string {
  return text.replace(ANSI, '');
}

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

export default function Playground({ projectId, tutorialId }: { projectId: string; tutorialId?: string }) {
  const router = useRouter();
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
  const [testing, setTesting] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [mainnetArmed, setMainnetArmed] = useState(false);
  const [interactOpen, setInteractOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideStep, setGuideStep] = useState(0);
  const [guideCheck, setGuideCheck] = useState<GuideCheck>({ status: 'idle' });
  const [notice, setNotice] = useState<{ id: number; text: string } | null>(null);
  const noticeTimer = useRef<number | undefined>(undefined);
  const [publishedId, setPublishedId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [shareNote, setShareNote] = useState('');
  const [built, setBuilt] = useState<{ network: typeof network; result: CompileResult } | null>(null);
  const [filesOpen, setFilesOpen] = useState(true);
  const [sideTab, setSideTab] = useState<'files' | 'git'>('files');
  const [runnerNote, setRunnerNote] = useState<string | null>(null);
  const [runnerSetup, setRunnerSetup] = useState(false);
  const runnerRef = useRef<RunnerSession | null>(null);
  const [outputOpen, setOutputOpen] = useState(true);
  const [filesWidth, setFilesWidth] = useState(FILES_DEFAULT);
  const [outputHeight, setOutputHeight] = useState(OUTPUT_DEFAULT);
  const [interactWidth, setInteractWidth] = useState(INTERACT_DEFAULT);
  const [interactWide, setInteractWide] = useState(false);
  const [interactResizing, setInteractResizing] = useState(false);
  const [guideWidth, setGuideWidth] = useState(GUIDE_DEFAULT);
  const [guideMode, setGuideMode] = useState<'dock' | 'float' | 'sheet'>('dock');
  const [pendingDelete, setPendingDelete] = useState<{ path: string; folder: boolean } | null>(null);
  const [skipDeletePrompt, setSkipDeletePrompt] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewDock, setPreviewDock] = useState(true);
  const [previewWidth, setPreviewWidth] = useState(PREVIEW_DEFAULT);
  const [envVersion, setEnvVersion] = useState(0);
  const previewWidthRef = useRef(PREVIEW_DEFAULT);
  const frameRef = useRef<HTMLDivElement>(null);
  const columnRef = useRef<HTMLDivElement>(null);
  const filesWidthRef = useRef(FILES_DEFAULT);
  const outputHeightRef = useRef(OUTPUT_DEFAULT);
  const interactWidthRef = useRef(INTERACT_DEFAULT);
  const guideWidthRef = useRef(GUIDE_DEFAULT);
  const layoutRef = useRef<EditorNode>(singlePane(''));
  const activePaneRef = useRef('pane-1');
  const projectRef = useRef<Project | null>(null);
  const wideRef = useRef(true);

  useEffect(() => {
    let live = true;
    void initStorage().then(() => {
      if (!live) return;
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
    });
    return () => { live = false; };
  }, [projectId]);

  // Live edits flow to an open runner tab.
  useEffect(() => {
    if (project && runnerRef.current && !runnerRef.current.update(project.files)) runnerRef.current = null;
  }, [project]);

  useEffect(() => () => runnerRef.current?.close(), []);

  const runInNode = () => {
    const current = projectRef.current;
    if (!current) return;
    if (runnerRef.current?.isOpen()) {
      setRunnerNote('The runner is already open in another tab. Close it to start a fresh one.');
      return;
    }
    const url = runnerUrl();
    if (!url) {
      setRunnerSetup(true);
      return;
    }
    const session = openRunner({
      url,
      name: current.name,
      files: current.files,
      onState: (state, detail) => {
        const labels: Record<string, string> = {
          waiting: 'Opening the runner…',
          booting: 'Runner: starting Node…',
          installing: 'Runner: installing packages…',
          starting: 'Runner: starting the dev server…',
          running: 'Runner: live. Edits here sync to the runner tab.',
          stopped: 'Runner: stopped.',
          error: 'Runner error: ' + (detail ?? 'see the runner tab.'),
          closed: '',
        };
        setRunnerNote(labels[state] || null);
        if (state === 'closed') runnerRef.current = null;
      },
      onSyncBack: ({ upserts, deletes }) => {
        const latest = projectRef.current;
        if (!latest) return;
        const files = { ...latest.files, ...upserts };
        for (const path of deletes) delete files[path];
        const next = { ...latest, files, lastEdited: Date.now() };
        replaceFiles(next);
        remember(next);
        setRunnerNote('Synced ' + (Object.keys(upserts).length + deletes.length) + ' file changes from the runner.');
      },
    });
    if (!session) {
      setRunnerNote('Your browser blocked the runner tab. Allow pop-ups for this site, then try again.');
      return;
    }
    runnerRef.current = session;
  };

  /** A pull or branch switch rewrote files: keep open tabs that still exist. */
  const replaceFiles = (next: Project) => {
    const restored = restoreLayout(layoutRef.current, Object.keys(next.files), paneFile(layoutRef.current, activePaneRef.current), activePaneRef.current);
    layoutRef.current = restored.layout;
    activePaneRef.current = restored.activeId;
    setLayout(restored.layout);
    setActivePane(restored.activeId);
    setCurrentFile(restored.file);
    setBuilt(null);
    setDiagnostics([]);
  };

  useEffect(() => {
    setMainnetArmed(false);
  }, [network]);

  useEffect(() => {
    if (!tutorialId) return;
    if (window.matchMedia('(min-width: 768px)').matches) setGuideOpen(true);
  }, [tutorialId]);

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
    const dock = window.matchMedia('(min-width: 1100px)');
    const phone = window.matchMedia('(max-width: 767px)');
    const apply = () => setGuideMode(dock.matches ? 'dock' : phone.matches ? 'sheet' : 'float');
    apply();
    const saved = Number(localStorage.getItem(GUIDE_KEY));
    if (Number.isFinite(saved) && saved >= 260 && saved <= 560) {
      guideWidthRef.current = saved;
      setGuideWidth(saved);
    }
    dock.addEventListener('change', apply);
    phone.addEventListener('change', apply);
    return () => {
      dock.removeEventListener('change', apply);
      phone.removeEventListener('change', apply);
    };
  }, []);

  useEffect(() => {
    const dock = window.matchMedia('(min-width: 1100px)');
    const apply = () => setPreviewDock(dock.matches);
    apply();
    dock.addEventListener('change', apply);
    return () => dock.removeEventListener('change', apply);
  }, []);

  const resizePreview = (delta: number) => {
    const max = Math.max(360, (frameRef.current?.clientWidth ?? 1200) * 0.6);
    const clamped = Math.min(max, Math.max(300, previewWidthRef.current - delta));
    previewWidthRef.current = clamped;
    setPreviewWidth(clamped);
  };

  const resizeGuide = (delta: number) => {
    const max = Math.min(560, (frameRef.current?.clientWidth ?? 1200) * 0.4);
    const clamped = Math.min(max, Math.max(260, guideWidthRef.current + delta));
    guideWidthRef.current = clamped;
    setGuideWidth(clamped);
    localStorage.setItem(GUIDE_KEY, String(clamped));
  };

  const resizeInteract = (delta: number) => {
    const max = Math.max(360, (frameRef.current?.clientWidth ?? 1200) - 120);
    const clamped = Math.min(max, Math.max(320, interactWidthRef.current - delta));
    interactWidthRef.current = clamped;
    setInteractWidth(clamped);
    setInteractWide(false);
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
    const moveFiles = moveBuildFiles(project);
    const moveSources = Object.keys(moveFiles).filter((path) => path.endsWith('.move'));
    if (moveSources.length > 0 && moveSources.every((path) => !moveFiles[path].trim())) {
      const named = moveFiles['Move.toml']?.match(/\[addresses\]\s*\n\s*([A-Za-z_]\w*)\s*=/)?.[1] ?? 'my_package';
      setBuilt(null);
      setDiagnostics([]);
      setLinks(null);
      setOutputOpen(true);
      setOutput([
        `Nothing to build yet: ${moveSources.join(', ')} ${moveSources.length === 1 ? 'is' : 'are'} empty.`,
        'Write a module, then Build. For example:',
        '',
        `module ${named}::${moveSources[0].split('/').pop()?.replace(/\.move$/, '') || 'main'} {`,
        '    public fun hello(): u64 { 1 }',
        '}',
      ].join('\n'));
      return;
    }
    setBuilding(true);
    setLinks(null);
    setOutput(`Building for ${network}…`);
    const result = await compilePackage(moveFiles, { network, origin: project.origin });
    const report = result.diagnostics.join('\n');
    setBuilt(result.success ? { network, result } : null);
    setDiagnostics(mapDiagnosticsToProject(project, parseMoveDiagnostics(report)));
    setOutput(report);
    setBuilding(false);
  };

  const activeSigner = () => session.address ?? account?.address ?? null;

  const fullStackEnv = (projectId: string): FullStackEnv => {
    const stored = typeof window === 'undefined' ? null : readStoredEnv(localStorage, projectId, network);
    return {
      network,
      packageId: stored?.packageId ?? null,
      objects: stored?.objects ?? {},
      address: activeSigner(),
      rpcUrl: RPC_URLS[network],
    };
  };

  /** Signs for the preview or TS tests. The key stays in this page; the sandbox only sends a serialized transaction. */
  const bridgeSign = async (txJson: string): Promise<{ digest: string }> => {
    const sender = activeSigner();
    if (!sender) throw new Error('Connect a wallet, create a burner, or import a key first.');
    const transaction = Transaction.from(txJson);
    transaction.setSender(sender);
    const client = dAppKit.getClient(network);
    const result = session.keypair
      ? await client.signAndExecuteTransaction({ signer: session.keypair, transaction, include: { effects: true } })
      : await dAppKit.signAndExecuteTransaction({ transaction, network });
    const view = readExecution(result);
    if (!view.ok || !view.digest) throw new Error(view.error ?? 'The transaction failed.');
    try { await client.waitForTransaction({ digest: view.digest }); } catch { /* still executed */ }
    requestBalanceRefresh();
    return { digest: view.digest };
  };

  /** After a deploy or upgrade: remember created objects and write generated/<module>.ts from the package ABI. */
  const refreshFullStack = async (packageId: string, digest?: string): Promise<string[]> => {
    const current = projectRef.current;
    if (!current) return [];
    const client = dAppKit.getClient(network);
    const notes: string[] = [];
    let objects = readStoredEnv(localStorage, current.id, network)?.objects ?? {};
    if (digest) {
      try {
        const full = await client.getTransaction({ digest, include: { effects: true, objectTypes: true } });
        const named = namedObjects(readExecution(full).created);
        if (Object.keys(named).length) objects = named;
      } catch { /* keep the objects we had */ }
    }
    writeStoredEnv(localStorage, { projectId: current.id, network, packageId, objects });
    for (const [name, id] of Object.entries(objects)) notes.push(`env.objects.${name} = ${id}`);
    let modules: ReturnType<typeof packageModules> = [];
    for (let attempt = 0; attempt < 4 && modules.length === 0; attempt += 1) {
      try {
        const response = await client.movePackageService.getPackage({ packageId, selector: { oneofKind: undefined } });
        modules = packageModules(response.response.package);
      } catch {
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
      }
    }
    if (modules.length) {
      const bindings = generateBindings(modules, { packageId, network });
      const latest = projectRef.current ?? current;
      remember({ ...latest, files: { ...latest.files, ...bindings }, lastEdited: Date.now() });
      notes.push(`Generated ${Object.keys(bindings).join(', ')}`);
    } else {
      notes.push('Could not read the package ABI to generate bindings. Deploy again or reload.');
    }
    setEnvVersion((value) => value + 1);
    return notes;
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
      let report = readExecution(result);
      if (!report.upgradeCapId && outcome.digest) {
        try {
          const full = await dAppKit.getClient(network).getTransaction({
            digest: outcome.digest,
            include: { effects: true, events: true, objectTypes: true },
          });
          report = readExecution(full);
        } catch {
          report = { ...report, packageId: outcome.packageId, digest: outcome.digest };
        }
      }
      const packageId = report.packageId ?? outcome.packageId;
      if (packageId) {
        setPublishedId(packageId);
        // A full-stack project with its preview open keeps the preview in view after deploy.
        if (!previewOpen) setInteractOpen(true);
        const records = rememberDeployment(readDeployments(localStorage), {
          projectId: project.id,
          network,
          packageId,
          upgradeCapId: report.upgradeCapId,
          digest: outcome.digest,
          at: Date.now(),
        });
        saveDeployments(localStorage, records);
      }
      requestBalanceRefresh();
      setLinks({ digest: outcome.digest, packageId });
      const deployedLines = [
        `Deployed to ${network}`,
        packageId ? `Package ${packageId}` : 'Package id was not in the effects',
        report.upgradeCapId ? `UpgradeCap ${report.upgradeCapId}` : 'UpgradeCap was not in the effects',
        `Digest ${outcome.digest}`,
      ];
      setOutput(deployedLines.join('\n'));
      if (packageId && usesScripts(project.files)) {
        const notes = await refreshFullStack(packageId, outcome.digest);
        setOutput([...deployedLines, ...notes].join('\n'));
      }
    } catch (err) {
      setOutput(err instanceof Error ? err.message : String(err));
    } finally {
      setDeploying(false);
    }
  };

  const activeTutorial = tutorialId ?? '';

  const handleTest = async (): Promise<{ ok: boolean; detail: string } | null> => {
    if (!project) return null;
    let ok = true;
    const moveFiles = moveBuildFiles(project);
    const found = findMoveTests(moveFiles);
    // TS tests are the yp. full-stack kind. An imported codebase keeps its own test runner.
    const tsFiles = isWorkspace(project) ? [] : tsTestFiles(project.files);
    setOutputOpen(true);
    if (found.length === 0 && tsFiles.length === 0) {
      setOutput(`No #[test] functions in this project.\nAdd one, or run \`${localTestCommand()}\` locally.`);
      return { ok: false, detail: 'This project has no tests yet. Add a #[test] function first.' };
    }
    setTesting(true);
    const sections: string[] = [];
    if (found.length > 0) {
      setOutput(`Running ${found.length} #[test] function${found.length === 1 ? '' : 's'}…`);
      const raw = await runMoveTests(moveFiles, { network, origin: project.origin });
      // The Move test runner colours its report with ANSI codes. The Output panel is plain text.
      const result = 'error' in raw ? { ...raw, error: stripAnsi(raw.error) } : { ...raw, output: stripAnsi(raw.output) };
      const listed = found.map((item) => `${item.module}::${item.name}`).join('\n');
      if ('error' in result || !result.passed) ok = false;
      if ('error' in result) {
        sections.push([`Test runner: ${result.error}`, ...result.notes, listed, `Local command: ${localTestCommand()}`].filter(Boolean).join('\n'));
      } else {
        sections.push([
          result.passed ? 'Tests passed' : 'Tests failed',
          ...result.notes,
          result.output,
          `Local command: ${localTestCommand()}`,
        ].filter(Boolean).join('\n'));
      }
      setOutput(sections.join('\n'));
    }
    if (tsFiles.length > 0) {
      const env = fullStackEnv(project.id);
      setOutput([...sections, `Running ${tsFiles.length} TS test file${tsFiles.length === 1 ? '' : 's'} on ${network}…`].join('\n\n'));
      const logs: string[] = [];
      try {
        const runtime = await import('@/lib/fullstack-runtime');
        const run = await runtime.runTsTests(project.files, env, async (txJson) => {
          if (network === 'mainnet') throw new Error('TS tests only sign on testnet.');
          return bridgeSign(txJson);
        }, (text) => logs.push(text));
        const summary = summarizeTsTests(run.results, run.error);
        if (!summary.ok) ok = false;
        sections.push([
          summary.ok ? 'TS tests passed' : 'TS tests failed',
          env.packageId ? `Package ${env.packageId}` : 'No deployment for this project on this network yet. Deploy to test against it.',
          ...logs.map((line) => `log: ${line}`),
          ...summary.lines,
        ].join('\n'));
      } catch (error) {
        ok = false;
        sections.push(`TS tests could not start: ${error instanceof Error ? error.message : String(error)}`);
      }
      setOutput(sections.join('\n\n'));
    }
    setTesting(false);
    return ok
      ? { ok, detail: 'every test passes. Move on to the next step.' }
      : { ok, detail: 'a test failed or did not compile. The Output panel shows which one.' };
  };

  const verifyGuide = async () => {
    setGuideCheck({ status: 'running' });
    const result = await handleTest();
    setGuideCheck(result ? { status: result.ok ? 'passed' : 'failed', detail: result.detail } : { status: 'idle' });
  };

  const changeGuideStep = (index: number) => {
    setGuideCheck({ status: 'idle' });
    setGuideStep(index);
  };

  const shareProject = async () => {
    const current = projectRef.current;
    if (!current) return;
    try {
      const token = await encodeShare({ name: current.name, files: current.files, folders: current.folders });
      await navigator.clipboard.writeText(`${window.location.origin}${sharePath(token)}`);
      setShareNote('Link copied');
    } catch (err) {
      setShareNote(err instanceof Error ? err.message : 'Could not share this project.');
    }
  };

  const commitName = () => {
    const current = projectRef.current;
    if (!current) return;
    const next = withProjectName(current, nameDraft);
    if (typeof next === 'string') {
      setOutput(next);
      return;
    }
    remember(next);
    setRenaming(false);
  };

  const duplicate = () => {
    const current = projectRef.current;
    if (!current) return;
    const copy = duplicateProject(current);
    saveProjects(mergeProject(loadProjects(), copy));
    router.push(`/p/${copy.id}${activeTutorial ? `?tutorial=${activeTutorial}` : ''}`);
  };

  const flash = (text: string) => {
    window.clearTimeout(noticeTimer.current);
    setNotice({ id: Date.now(), text });
    noticeTimer.current = window.setTimeout(() => setNotice(null), 3500);
  };

  useEffect(() => () => window.clearTimeout(noticeTimer.current), []);

  /** Writes checkpoint or solution files into the project, opens the main file and confirms what changed. */
  const applyCheckpoint = (partial: FileMap, file?: string, label: 'checkpoint' | 'solution' = 'checkpoint') => {
    const current = projectRef.current;
    if (!current) return;
    const plan = planGuideApply(current.files, partial, file, label);
    if (plan.changed.length > 0) {
      setBuilt(null);
      setDiagnostics([]);
      remember({ ...current, files: plan.files, lastEdited: Date.now() });
    }
    const open = plan.open;
    if (open) {
      selectFile(open);
      // Desktop: move the cursor to the top of the file. Phones skip focus so the keyboard stays down.
      if (window.matchMedia('(pointer: fine)').matches) setReveal({ file: open, line: 1, column: 1, id: Date.now() });
    }
    flash(plan.message);
  };

  const runTutorialAction = (action: TutorialAction) => {
    if (action === 'build') void handleBuild();
    if (action === 'test') void handleTest();
    if (action === 'deploy') void handleDeploy();
    if (action === 'interact') {
      setInteractOpen(true);
      setGuideOpen(false);
    }
  };

  const startTutorial = (id: string) => {
    const tutorial = tutorialById(id);
    if (!tutorial) return;
    if (activeTutorial === id) {
      setGuideOpen(true);
      return;
    }
    const created = createProjectFromFiles(tutorial.title, tutorial.files, { kind: 'template' });
    saveProjects(mergeProject(loadProjects(), created));
    router.push(`/p/${created.id}?tutorial=${tutorial.id}`);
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
  const signerReady = Boolean(session.address ?? account?.address);
  const buildReady = Boolean(built?.result.modules && built.network === network);
  const deployReady = signerReady && buildReady && !building && !deploying && !testing;
  const deployReason = !signerReady
    ? 'Connect a wallet, create a burner, or import a key to deploy.'
    : !built
      ? 'Build the package before deploying.'
      : built.network !== network
        ? `This build is for ${built.network}. Build again for ${network}.`
        : deploying
          ? 'Deploying…'
          : mainnetArmed
            ? 'Click again to publish on mainnet. This spends real SUI.'
            : 'Publish this build.';
  const deployLabel = deploying ? 'Deploying…' : mainnetArmed ? 'Confirm mainnet deploy' : 'Deploy';
  const busy = building || deploying || testing;
  const hasFrontend = Boolean(frontendEntry(project.files));
  const moveReady = hasMovePackage(project);
  const gitChanges = projectChanges(project).length;
  const openGit = () => { setSideTab('git'); setFilesOpen(true); };
  const previewEnv = hasFrontend && previewOpen ? fullStackEnv(project.id) : null;
  const signerLabel = session.address ? `${session.kind === 'burner' ? 'Burner' : 'Imported key'} ${shortAddress(session.address)}` : account ? `Wallet ${shortAddress(account.address)}` : null;

  return (
    <div className="flex h-dvh flex-col pb-3" style={{ background: 'transparent', color: 'var(--color-ink)' }}>
      <TopBar
        leading={
          renaming ? (
            <form onSubmit={(event) => { event.preventDefault(); commitName(); }} className="flex items-center gap-2">
              <input aria-label="Project name" value={nameDraft} onChange={(event) => setNameDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') setRenaming(false); }} className="h-9 w-40 rounded-full bg-white/10 px-3 text-[13px] text-white" />
              <button type="submit" className="h-9 rounded-full bg-white/10 px-3 text-[13px] text-white">Save</button>
            </form>
          ) : (
            <span className="flex min-h-9 min-w-0 max-w-[18rem] items-center gap-2">
              <button type="button" title="Rename project" onClick={() => { setNameDraft(project.name); setRenaming(true); }} className="truncate text-[13px] text-white/70">{project.name}</button>
              <RepoAvatar origin={project.origin} />
            </span>
          )
        }
        primary={moveReady ? (
          <>
            <button
              type="button"
              onClick={() => { void handleBuild(); }}
              disabled={busy}
              aria-busy={building}
              className="inline-flex h-11 items-center gap-2 rounded-full bg-white/10 px-3.5 text-[13px] font-semibold text-white disabled:opacity-50 md:h-9"
            >
              {building && <span className="spinner" aria-hidden="true" />}
              {building ? 'Building' : 'Build'}
            </button>
            <button
              type="button"
              onClick={() => { void handleDeploy(); }}
              disabled={!deployReady && !mainnetArmed}
              title={deployReason}
              aria-disabled={!deployReady && !mainnetArmed}
              className={`inline-flex h-11 items-center rounded-full px-3.5 text-[13px] font-semibold md:h-9 ${deployReady || mainnetArmed ? '' : 'cursor-not-allowed bg-white/10 text-white/45'}`}
              style={deployReady || mainnetArmed ? { background: 'var(--color-accent)', color: 'var(--color-accent-ink)' } : undefined}
            >
              <span className="md:hidden">{deploying ? '…' : mainnetArmed ? 'Confirm' : 'Deploy'}</span>
              <span className="hidden md:inline">{deployLabel}</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={openGit}
            title="No Move package in this workspace. Build and Deploy appear when one is added."
            className="inline-flex h-11 items-center gap-2 rounded-full bg-white/10 px-3.5 text-[13px] font-semibold text-white md:h-9"
          >
            Git{gitChanges > 0 && <span className="tnum rounded-full bg-white/15 px-1.5 text-[12px]">{gitChanges}</span>}
          </button>
        )}
      >
        <div className="flex w-full flex-col gap-2 md:hidden">
          {renaming ? (
            <form onSubmit={(event) => { event.preventDefault(); commitName(); }} className="flex gap-2">
              <input aria-label="Project name" value={nameDraft} onChange={(event) => setNameDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') setRenaming(false); }} className="h-11 min-w-0 flex-1 rounded-full bg-white/10 px-3 text-[13px] text-white" />
              <button type="submit" className="h-11 rounded-full bg-white/10 px-3 text-[13px] text-white">Save</button>
            </form>
          ) : (
            <button type="button" data-keep-menu className="h-11 rounded-full bg-white/10 px-3 text-[13px] text-white" onClick={() => { setNameDraft(project.name); setRenaming(true); }}>Rename project</button>
          )}
          <button type="button" className="h-11 rounded-full bg-white/10 px-3 text-[13px] text-white" onClick={duplicate}>Duplicate project</button>
          <button type="button" className="h-11 rounded-full bg-white/10 px-3 text-[13px] text-white" onClick={() => { setSideTab('files'); setFilesOpen((open) => !open); }}>Files</button>
          <button type="button" className="h-11 rounded-full bg-white/10 px-3 text-[13px] text-white" onClick={openGit}>Git{gitChanges > 0 ? ' · ' + gitChanges + ' change' + (gitChanges === 1 ? '' : 's') : ''}</button>
        </div>
        {moveReady && <button type="button" onClick={() => { void handleTest(); }} disabled={busy} title="Run #[test] functions in the browser" className="h-11 w-full rounded-full bg-white/10 px-3 text-[13px] font-semibold text-white disabled:opacity-50 md:h-9 md:w-auto">
          {testing ? 'Testing…' : 'Test'}
        </button>}
        <button type="button" onClick={() => { void shareProject(); }} title="Copy a link that opens this package" className="h-11 w-full rounded-full bg-white/10 px-3 text-[13px] text-white md:h-9 md:w-auto">
          {shareNote || 'Share'}
        </button>
        <button type="button" onClick={() => { setGuideOpen((open) => !open); if (!guideOpen) setInteractOpen(false); }} aria-pressed={guideOpen} className="h-11 w-full rounded-full bg-white/10 px-3 text-[13px] text-white md:h-9 md:w-auto">Guide</button>
        {moveReady && <button type="button" onClick={() => { setInteractOpen((open) => !open); if (!interactOpen) setGuideOpen(false); }} aria-pressed={interactOpen} className="h-11 w-full rounded-full bg-white/10 px-3 text-[13px] text-white md:h-9 md:w-auto">Interact</button>}
        {hasFrontend && (
          <button type="button" onClick={() => { setPreviewOpen((open) => !open); if (!previewOpen) setInteractOpen(false); }} aria-pressed={previewOpen} title="Run the frontend in a sandboxed live preview" className="h-11 w-full rounded-full bg-white/10 px-3 text-[13px] text-white md:h-9 md:w-auto">Preview</button>
        )}
        {needsNode(project) && (
          <button type="button" onClick={runInNode} title="Run this project with Node in the WebContainer runner (new tab)" className="h-11 w-full rounded-full bg-white/10 px-3 text-[13px] text-white md:h-9 md:w-auto">Run in Node</button>
        )}
        <div data-keep-menu className="contents"><WalletBar /></div>
      </TopBar>
      {notice && <div key={notice.id} role="status" className="toast">{notice.text}</div>}
      {runnerNote && (
        <div role="status" className="mx-3 mt-2 flex items-center gap-3 rounded-[10px] border px-3 py-2 text-[13px] sm:mx-4" style={{ borderColor: 'var(--color-hairline)', background: 'var(--color-surface)', color: 'var(--color-ink)' }}>
          <span className="min-w-0 flex-1">{runnerNote}</span>
          <button type="button" className="ctl ctl-ghost" onClick={() => setRunnerNote(null)}>Dismiss</button>
        </div>
      )}
      {runnerSetup && (
        <Modal onClose={() => setRunnerSetup(false)} labelledBy="runner-setup-title" size="md">
          <h2 id="runner-setup-title" className="text-[16px] font-medium leading-5" style={{ color: 'var(--color-ink-strong)' }}>Set up the Node runner</h2>
          <p className="mt-2 text-[14px] leading-5">
            Run in Node opens a separate runner app that needs its own site, so its isolation headers never touch wallets on yp.
            This deployment has no runner URL yet.
          </p>
          <ol className="mt-3 list-decimal space-y-1 pl-5 text-[13px] leading-5" style={{ color: 'var(--color-ink)' }}>
            <li>Deploy the <span className="font-mono">runner/</span> folder as its own Vercel project (for example run.yp.cybwithflourish.tech).</li>
            <li>Set <span className="font-mono">NEXT_PUBLIC_RUNNER_URL</span> on yp. to that URL and redeploy.</li>
            <li>Set <span className="font-mono">VITE_ALLOWED_ORIGINS</span> on the runner to this site&apos;s URL.</li>
          </ol>
          <p className="mt-3 text-[12px]" style={{ color: 'var(--color-ink-subtle)' }}>In local dev, run <span className="font-mono">npm run dev</span> in runner/ and yp. uses http://localhost:5173.</p>
          <div className="mt-5 flex justify-end">
            <button type="button" data-autofocus onClick={() => setRunnerSetup(false)} className="dialog-btn-primary h-11 rounded-full px-4 text-[13px] font-semibold sm:h-10">Got it</button>
          </div>
        </Modal>
      )}

      <div ref={frameRef} className="glass relative mx-3 mt-3 flex min-h-0 flex-1 overflow-hidden rounded-[20px] sm:mx-4">
        {filesOpen && (
          <button type="button" aria-label="Hide files" className="absolute inset-0 z-10 bg-black/35 md:hidden" onClick={() => setFilesOpen(false)} />
        )}
        <aside
          className={`${filesOpen ? 'absolute inset-y-0 left-0 z-20 flex w-[min(18rem,88vw)]' : 'hidden'} md:static md:z-auto md:flex md:w-[var(--files-w)] shrink-0 flex-col border-r`}
          style={{ '--files-w': filesOpen ? `${filesWidth}px` : '2.25rem', background: 'var(--color-surface)', borderColor: 'var(--color-hairline)' } as React.CSSProperties}
        >
          {filesOpen ? (
            <>
            <div role="tablist" aria-label="Sidebar" className="flex shrink-0 items-end gap-4 border-b px-3 pt-1" style={{ borderColor: 'var(--color-hairline)' }}>
              <button type="button" role="tab" id="side-tab-files" aria-controls="side-panel" aria-selected={sideTab === 'files'} className="panel-tab" onClick={() => setSideTab('files')}>Files</button>
              <button type="button" role="tab" id="side-tab-git" aria-controls="side-panel" aria-selected={sideTab === 'git'} className="panel-tab inline-flex items-center gap-1.5" onClick={() => setSideTab('git')}>
                Git{gitChanges > 0 && <span className="status-badge" data-status="modified" aria-label={gitChanges + ' changes'}>{gitChanges}</span>}
              </button>
            </div>
            <div id="side-panel" role="tabpanel" aria-labelledby={sideTab === 'git' ? 'side-tab-git' : 'side-tab-files'} className="flex min-h-0 flex-1 flex-col">
            {sideTab === 'git' ? (
              <GitPanel
                project={project}
                onChange={(next, filesReplaced) => {
                  if (filesReplaced) replaceFiles(next);
                  remember(next);
                }}
              />
            ) : (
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
            )}
            </div>
            </>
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

        {guideOpen && (
          <>
            {guideMode !== 'dock' && (
              <button type="button" aria-label="Hide guide" className="fade-in absolute inset-0 z-20 bg-black/40" onClick={() => setGuideOpen(false)} />
            )}
            <aside
              data-guide-mode={guideMode}
              className={guideMode === 'dock'
                ? 'slide-in-left relative flex min-w-0 shrink-0 flex-col border-r'
                : guideMode === 'float'
                  ? 'slide-in-left absolute inset-y-2 left-2 z-30 flex w-[min(400px,calc(100%-4rem))] flex-col overflow-hidden rounded-[18px] border shadow-2xl'
                  : 'slide-in-up absolute inset-x-0 bottom-0 z-30 flex max-h-[78%] min-h-[45%] flex-col overflow-hidden rounded-t-[22px] border-t shadow-2xl'}
              style={{
                width: guideMode === 'dock' ? guideWidth : undefined,
                background: guideMode === 'dock' ? 'var(--color-surface)' : 'var(--panel-bg)',
                borderColor: 'var(--color-hairline)',
                backdropFilter: guideMode === 'dock' ? undefined : 'blur(22px) saturate(1.4)',
              }}
            >
              <TutorialGuide
                key={activeTutorial ?? 'none'}
                tutorial={tutorialById(activeTutorial)}
                step={guideStep}
                onStep={changeGuideStep}
                onVerify={() => { void verifyGuide(); }}
                check={guideCheck}
                busy={building || testing || deploying}
                onApply={applyCheckpoint}
                onAction={runTutorialAction}
                onStart={startTutorial}
                onClose={() => setGuideOpen(false)}
                variant={guideMode}
              />
            </aside>
            {guideMode === 'dock' && (
              <Sash axis="x" label="Resize guide" onMove={resizeGuide} onReset={() => { guideWidthRef.current = GUIDE_DEFAULT; setGuideWidth(GUIDE_DEFAULT); localStorage.setItem(GUIDE_KEY, String(GUIDE_DEFAULT)); }} />
            )}
          </>
        )}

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
            <div className="flex h-9 items-center gap-3 px-4 min-w-0">
              <button
                type="button"
                onClick={() => setOutputOpen((open) => !open)}
                className="flex h-full min-w-0 items-center gap-2 text-[13px]"
                style={{ color: 'var(--color-ink-subtle)' }}
                aria-expanded={outputOpen}
              >
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style={{ transform: outputOpen ? 'rotate(90deg)' : undefined }}>
                  <path d="M4 2.2 L8 6 L4 9.8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                Output
                {errorCount > 0 ? <span style={{ color: 'var(--color-danger)' }}>{` · ${errorCount} error${errorCount === 1 ? '' : 's'}`}</span> : ''}
                {session.address ? ` · ${session.kind === 'burner' ? 'Burner' : 'Imported key'} ${shortAddress(session.address)}` : account ? ` · ${shortAddress(account.address)}` : ''}
              </button>
              <button
                type="button"
                title="Format the open Move file"
                onClick={() => window.dispatchEvent(new CustomEvent('yeti-format-move', { detail: currentFile }))}
                className="ml-auto inline-flex h-6 items-center rounded-full px-3 py-0.5 text-[13px]"
                style={{ color: 'var(--color-ink-subtle)' }}
              >
                Format
              </button>
            </div>
            {outputOpen && (
              <pre className="flex-1 overflow-auto px-4 pb-4 text-[12px] whitespace-pre-wrap" style={{ fontFamily: 'var(--font-mono)' }}>
                {output.split('\n').map((line, index) => {
                  const parsed = diagnosticLocation(line);
                  const location = parsed ? { ...parsed, file: projectPathFromPackage(project, parsed.file) } : null;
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
        {previewEnv && previewDock && (
          <Sash axis="x" label="Resize preview" onMove={resizePreview} onReset={() => { previewWidthRef.current = PREVIEW_DEFAULT; setPreviewWidth(PREVIEW_DEFAULT); }} />
        )}
        {previewEnv && (
          <aside
            aria-label="Preview"
            data-env-version={envVersion}
            className={previewDock ? 'relative flex min-w-0 shrink-0 flex-col border-l' : 'slide-in-up absolute inset-0 z-30 flex flex-col overflow-hidden'}
            style={{ width: previewDock ? previewWidth : undefined, background: previewDock ? 'var(--color-surface)' : 'linear-gradient(var(--color-surface), var(--color-surface)), var(--color-canvas)', borderColor: 'var(--color-hairline)' }}
          >
            <PreviewPane
              files={project.files}
              env={previewEnv}
              signerLabel={signerLabel}
              onSign={bridgeSign}
              onClose={() => setPreviewOpen(false)}
              variant={previewDock ? 'dock' : 'sheet'}
            />
          </aside>
        )}
        {interactOpen && (
          <button type="button" aria-label="Hide interact" className="fade-in absolute inset-0 z-30 bg-black/40 md:hidden" onClick={() => setInteractOpen(false)} />
        )}
        {!interactOpen && (
          <button
            type="button"
            onClick={() => { setInteractOpen(true); setGuideOpen(false); }}
            aria-label="Open interact panel"
            title="Slide open the Interact panel"
            className="interact-pull absolute right-0 top-1/2 z-30 hidden -translate-y-1/2 flex-col items-center gap-2 rounded-l-xl border border-r-0 px-1.5 py-3 text-[11px] font-semibold uppercase tracking-wider transition-colors md:flex"
            style={{ background: 'var(--color-surface)', borderColor: 'var(--color-hairline)', color: 'var(--color-accent-soft)', boxShadow: '-6px 0 18px rgb(0 0 0 / 0.18)' }}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M8 2.2 L4 6 L8 9.8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
            <span style={{ writingMode: 'vertical-rl' }}>Interact</span>
          </button>
        )}
        <aside
          aria-label="Interact"
          aria-hidden={!interactOpen}
          inert={!interactOpen}
          data-open={interactOpen ? 'true' : 'false'}
          data-resizing={interactResizing ? 'true' : 'false'}
          className="interact-drawer absolute inset-y-0 right-0 z-40 flex max-w-full flex-col border-l md:inset-y-2 md:right-2 md:max-w-[calc(100%-1rem)] md:rounded-[18px] md:border"
          style={{
            width: wide ? (interactWide ? 'min(960px, calc(100% - 3rem))' : interactWidth) : 'min(26rem, 94vw)',
            transform: interactOpen ? 'translateX(0)' : 'translateX(calc(100% + 1rem))',
            background: 'var(--panel-bg)',
            borderColor: 'var(--color-hairline)',
            backdropFilter: 'blur(24px) saturate(1.5)',
            boxShadow: interactOpen ? '-18px 0 48px rgb(0 0 0 / 0.35)' : 'none',
          }}
        >
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize interact"
            title="Drag to resize. Double-click to reset."
            className="group absolute inset-y-0 -left-1.5 z-10 hidden w-3 cursor-ew-resize touch-none md:block"
            onDoubleClick={() => { interactWidthRef.current = INTERACT_DEFAULT; setInteractWidth(INTERACT_DEFAULT); setInteractWide(false); }}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              const node = event.currentTarget;
              let last = event.clientX;
              if (interactWide) {
                const current = node.parentElement?.getBoundingClientRect().width ?? interactWidthRef.current;
                interactWidthRef.current = current;
                setInteractWidth(current);
                setInteractWide(false);
              }
              setInteractResizing(true);
              try { node.setPointerCapture(event.pointerId); } catch { /* synthetic pointer */ }
              const move = (moveEvent: PointerEvent) => {
                const delta = moveEvent.clientX - last;
                last = moveEvent.clientX;
                if (delta) resizeInteract(delta);
              };
              const up = () => {
                setInteractResizing(false);
                node.removeEventListener('pointermove', move);
                node.removeEventListener('pointerup', up);
                node.removeEventListener('pointercancel', up);
              };
              node.addEventListener('pointermove', move);
              node.addEventListener('pointerup', up);
              node.addEventListener('pointercancel', up);
            }}
          >
            <span className="pointer-events-none absolute left-1/2 top-1/2 h-10 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/40 opacity-60 transition-opacity group-hover:opacity-100" />
          </div>
          <InteractPanel
            projectId={project.id}
            network={network}
            packageId={publishedId}
            files={moveBuildFiles(project)}
            origin={project.origin}
            wide={wide && (interactWide || interactWidth >= 680)}
            expanded={interactWide}
            canExpand={wide}
            onToggleExpand={() => setInteractWide((value) => !value)}
            onClose={() => setInteractOpen(false)}
            onUpgraded={(id) => {
              setPublishedId(id);
              if (usesScripts(project.files)) {
                void refreshFullStack(id).then((notes) => setOutput((text) => [text, `Upgraded package ${id}`, ...notes].join('\n')));
              }
            }}
          />
        </aside>
      </div>
      {pendingDelete && (
        <Modal onClose={() => setPendingDelete(null)} labelledBy="delete-file-title">
          <h2 id="delete-file-title" className="display text-[24px] break-words">Delete {pendingDelete.path.split('/').pop()}?</h2>
          <p className="mt-3 text-[14px] leading-relaxed break-words" style={{ color: 'var(--color-ink)' }}>
            {pendingDelete.folder
              ? `This removes ${pendingDelete.path} and every file inside it from the saved project in this browser.`
              : `This removes ${pendingDelete.path} from the saved project in this browser.`}
          </p>
          <label className="mt-4 flex min-h-11 cursor-pointer items-center gap-2 text-[13px] sm:min-h-0" style={{ color: 'var(--color-ink-subtle)' }}>
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--color-accent)]"
              checked={skipDeletePrompt}
              onChange={(event) => setSkipDeletePrompt(event.target.checked)}
            />
            Don&apos;t ask again
          </label>
          <div className="mt-5 flex justify-end gap-2">
            <button data-autofocus type="button" onClick={() => setPendingDelete(null)} className="dialog-btn h-11 rounded-full px-4 text-[13px] font-medium sm:h-10">
              Cancel
            </button>
            <button type="button" onClick={confirmDelete} className="dialog-btn-danger h-11 rounded-full px-4 text-[13px] font-semibold sm:h-10">
              Delete
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
