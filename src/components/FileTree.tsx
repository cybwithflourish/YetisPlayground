// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { FILE_DRAG_TYPE } from '@/lib/editor-layout';
import { fileName, joinPath, parentPath } from '@/lib/project-files';

interface FileTreeProps {
  files: string[];
  folders?: string[];
  current: string;
  onSelect: (path: string) => void;
  onCreate: (path: string) => string | void;
  onCreateFolder: (path: string) => string | void;
  onRename: (from: string, to: string) => string | void;
  onDuplicate: (path: string) => void;
  onMove: (from: string, folder: string) => void;
  onDelete: (path: string, folder: boolean) => void;
  onDownload: () => void;
  onCollapse: () => void;
  problems?: ReadonlySet<string>;
}

interface TreeNode {
  name: string;
  path: string;
  file: boolean;
  children: TreeNode[];
}

export function buildTree(files: string[], folders: string[] = []): TreeNode[] {
  interface Draft {
    name: string;
    path: string;
    file: boolean;
    children: Map<string, Draft>;
  }

  const root = new Map<string, Draft>();
  for (const filePath of files) {
    const parts = filePath.split('/').filter(Boolean);
    let level = root;
    let walked = '';
    parts.forEach((part, index) => {
      walked = walked ? `${walked}/${part}` : part;
      const isFile = index === parts.length - 1;
      let node = level.get(part);
      if (!node) {
        node = { name: part, path: walked, file: isFile, children: new Map() };
        level.set(part, node);
      }
      if (isFile) node.file = true;
      level = node.children;
    });
  }

  for (const folder of folders) {
    const parts = folder.split('/').filter(Boolean);
    let level = root;
    let walked = '';
    for (const part of parts) {
      walked = walked ? `${walked}/${part}` : part;
      let node = level.get(part);
      if (!node) {
        node = { name: part, path: walked, file: false, children: new Map() };
        level.set(part, node);
      }
      node.file = false;
      level = node.children;
    }
  }

  const freeze = (map: Map<string, Draft>): TreeNode[] => {
    const nodes = [...map.values()].map((node) => ({
      name: node.name,
      path: node.path,
      file: node.file,
      children: freeze(node.children),
    }));
    nodes.sort((a, b) => Number(a.file) - Number(b.file) || a.name.localeCompare(b.name));
    return nodes;
  };

  return freeze(root);
}

function parentsOf(filePath: string): string[] {
  const parts = filePath.split('/');
  const parents: string[] = [];
  for (let index = 1; index < parts.length; index += 1) {
    parents.push(parts.slice(0, index).join('/'));
  }
  return parents;
}

function defaultOpen(files: string[], current: string): Set<string> {
  const open = new Set<string>(parentsOf(current));
  for (const file of files) {
    const [top] = file.split('/');
    if (top && file.includes('/') && ['sources', 'tests', 'examples', 'scripts'].includes(top)) {
      open.add(top);
    }
  }
  return open;
}

function Chevron({ direction }: { direction: 'right' | 'down' | 'left' }) {
  const rotation = direction === 'down' ? 90 : direction === 'left' ? 180 : 0;
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" className="shrink-0" style={{ transform: `rotate(${rotation}deg)` }}>
      <path d="M4 2.2 L8 6 L4 9.8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function TreeRows({
  nodes,
  depth,
  current,
  open,
  renaming,
  renameDraft,
  dropTarget,
  onToggle,
  onSelect,
  onDelete,
  onDuplicate,
  onMove,
  onStartRename,
  onRenameDraft,
  onCommitRename,
  onCancelRename,
  onDropTarget,
  renameError,
  problems,
}: {
  nodes: TreeNode[];
  depth: number;
  current: string;
  open: Set<string>;
  renaming: string | null;
  renameDraft: string;
  dropTarget: string | null;
  onToggle: (path: string) => void;
  onSelect: (path: string) => void;
  onDelete: (path: string, folder: boolean) => void;
  onDuplicate: (path: string) => void;
  onMove: (from: string, folder: string) => void;
  onStartRename: (path: string) => void;
  onRenameDraft: (value: string) => void;
  onCommitRename: (from: string) => void;
  onCancelRename: () => void;
  onDropTarget: (path: string | null) => void;
  renameError: string;
  problems?: ReadonlySet<string>;
}) {
  return (
    <>
      {nodes.map((node) => {
        const expanded = open.has(node.path);
        const selected = node.file && node.path === current;
        return (
          <div key={node.path}>
            <div
              className="flex items-center rounded-md"
              style={{ background: dropTarget === node.path ? 'var(--color-surface-2)' : 'transparent' }}
              onDragOver={(event) => {
                if (node.file) {
                  event.stopPropagation();
                  return;
                }
                if (![...event.dataTransfer.types].includes(FILE_DRAG_TYPE)) return;
                event.preventDefault();
                event.stopPropagation();
                onDropTarget(node.path);
              }}
              onDrop={(event) => {
                if (node.file) return;
                event.preventDefault();
                event.stopPropagation();
                const from = event.dataTransfer.getData(FILE_DRAG_TYPE);
                onDropTarget(null);
                if (from) onMove(from, node.path);
              }}
            >
            {renaming === node.path ? (
              <form
                className="min-w-0 flex-1"
                style={{ paddingLeft: 8 + depth * 14 }}
                onSubmit={(event) => { event.preventDefault(); onCommitRename(node.path); }}
              >
                <input
                  autoFocus
                  aria-label={`Rename ${node.name}`}
                  value={renameDraft}
                  onChange={(event) => onRenameDraft(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Escape') onCancelRename(); }}
                  onBlur={() => onCommitRename(node.path)}
                  className="h-7 w-full rounded-md border px-1 text-[13px]"
                  style={{ background: 'var(--color-surface)', color: 'var(--color-ink-strong)', borderColor: 'var(--color-hairline)' }}
                />
                {renameError && <p className="mt-1 text-[12px]" style={{ color: 'var(--color-danger)' }}>{renameError}</p>}
              </form>
            ) : (
            <button
              type="button"
              draggable={node.file}
              onDragStart={(event) => {
                if (!node.file) return;
                event.dataTransfer.setData(FILE_DRAG_TYPE, node.path);
                event.dataTransfer.setData('text/plain', node.path);
                event.dataTransfer.effectAllowed = 'copy';
              }}
              onClick={() => (node.file ? onSelect(node.path) : onToggle(node.path))}
              onDoubleClick={() => onStartRename(node.path)}
              className="min-w-0 flex-1 flex items-center gap-1.5 py-1 rounded-md text-left"
              style={{
                paddingLeft: 8 + depth * 14,
                background: selected ? 'var(--color-surface-2)' : 'transparent',
                color: selected ? 'var(--color-ink-strong)' : 'var(--color-ink)',
              }}
            >
              {node.file ? (
                <span className="w-3 shrink-0 inline-flex items-center justify-center">
                  {problems?.has(node.path) ? <span className="h-1.5 w-1.5 rounded-full" style={{ background: '#e06c6c' }} /> : null}
                </span>
              ) : <Chevron direction={expanded ? 'down' : 'right'} />}
              <span className="truncate">{node.name}</span>
            </button>
            )}
            {node.file && (
              <button
                type="button"
                aria-label={`Duplicate ${node.name}`}
                title={`Duplicate ${node.name}`}
                onClick={() => onDuplicate(node.path)}
                className="h-6 w-6 shrink-0 rounded-md text-[12px] leading-none hover:bg-[var(--color-surface-2)]"
                style={{ color: 'var(--color-ink-subtle)' }}
              >
                ⧉
              </button>
            )}
            <button
              type="button"
              aria-label={`Delete ${node.name}`}
              title={`Delete ${node.name}`}
              onClick={() => onDelete(node.path, !node.file)}
              className="mr-1 h-6 w-6 shrink-0 rounded-md text-[14px] leading-none hover:bg-[var(--color-surface-2)]"
              style={{ color: 'var(--color-ink-subtle)' }}
            >
              ×
            </button>
            </div>
            {!node.file && expanded && (
              <TreeRows
                nodes={node.children}
                depth={depth + 1}
                current={current}
                open={open}
                renaming={renaming}
                renameDraft={renameDraft}
                dropTarget={dropTarget}
                onToggle={onToggle}
                onSelect={onSelect}
                onDelete={onDelete}
                onDuplicate={onDuplicate}
                onMove={onMove}
                onStartRename={onStartRename}
                onRenameDraft={onRenameDraft}
                onCommitRename={onCommitRename}
                onCancelRename={onCancelRename}
                onDropTarget={onDropTarget}
                renameError={renameError}
                problems={problems}
              />
            )}
          </div>
        );
      })}
    </>
  );
}

export default function FileTree({
  files,
  folders = [],
  current,
  onSelect,
  onCreate,
  onCreateFolder,
  onRename,
  onDuplicate,
  onMove,
  onDelete,
  onDownload,
  onCollapse,
  problems,
}: FileTreeProps) {
  const tree = useMemo(() => buildTree(files, folders), [files, folders]);
  const [open, setOpen] = useState<Set<string>>(() => defaultOpen(files, current));
  const [creating, setCreating] = useState<'file' | 'folder' | null>(null);
  const [draft, setDraft] = useState('');
  const [createError, setCreateError] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [renameError, setRenameError] = useState('');
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const ignoreRenameBlur = useRef(false);
  const seenFolders = useRef(new Set(folders));

  useEffect(() => {
    setOpen((previous) => {
      const next = new Set(previous);
      for (const parent of parentsOf(current)) next.add(parent);
      return next;
    });
  }, [current]);

  useEffect(() => {
    const added = folders.filter((folder) => !seenFolders.current.has(folder));
    seenFolders.current = new Set(folders);
    if (added.length === 0) return;
    setOpen((previous) => {
      const next = new Set(previous);
      for (const folder of added) {
        next.add(folder);
        for (const parent of parentsOf(folder)) next.add(parent);
      }
      return next;
    });
  }, [folders]);

  const toggle = (path: string) => {
    setOpen((previous) => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  return (
    <div className="flex flex-col h-full min-h-0 text-[13px]">
      <div className="flex items-center justify-between px-3 py-3">
        <p className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--color-ink-subtle)' }}>
          Files
        </p>
        <span className="flex items-center gap-1">
          <button
            type="button"
            aria-label="New file"
            title="New file"
            onClick={() => { setCreating('file'); setCreateError(''); }}
            className="h-6 w-6 inline-flex items-center justify-center rounded-md text-[16px] leading-none hover:bg-[var(--color-surface-2)]"
            style={{ color: 'var(--color-ink-subtle)' }}
          >
            +
          </button>
          <button
            type="button"
            aria-label="New folder"
            title="New folder"
            onClick={() => { setCreating('folder'); setCreateError(''); }}
            className="h-6 w-6 inline-flex items-center justify-center rounded-md text-[13px] leading-none hover:bg-[var(--color-surface-2)]"
            style={{ color: 'var(--color-ink-subtle)' }}
          >
            ⌂
          </button>
          <button
            type="button"
            aria-label="Save package to a folder or download a zip"
            title="Save package to a folder or download a zip"
            onClick={onDownload}
            className="h-6 w-6 inline-flex items-center justify-center rounded-md text-[13px] leading-none hover:bg-[var(--color-surface-2)]"
            style={{ color: 'var(--color-ink-subtle)' }}
          >
            ↓
          </button>
          <button
            type="button"
            aria-label="Hide files"
            title="Hide files"
            onClick={onCollapse}
            className="h-6 w-6 inline-flex items-center justify-center rounded-md hover:bg-[var(--color-surface-2)]"
            style={{ color: 'var(--color-ink-subtle)' }}
          >
            <Chevron direction="left" />
          </button>
        </span>
      </div>
      <div
        className="flex-1 overflow-auto px-2 pb-3"
        onDragOver={(event) => {
          if (![...event.dataTransfer.types].includes(FILE_DRAG_TYPE)) return;
          event.preventDefault();
          setDropTarget('');
        }}
        onDrop={(event) => {
          const from = event.dataTransfer.getData(FILE_DRAG_TYPE);
          setDropTarget(null);
          if (from) onMove(from, '');
        }}
      >
        {creating && (
          <form
            className="mb-2 px-1"
            onSubmit={(event) => {
              event.preventDefault();
              const error = creating === 'folder' ? onCreateFolder(draft) : onCreate(draft);
              if (error) {
                setCreateError(error);
                return;
              }
              setDraft('');
              setCreateError('');
              setCreating(null);
            }}
          >
            <input
              autoFocus
              aria-label={creating === 'folder' ? 'New folder path' : 'New file path'}
              value={draft}
              placeholder={creating === 'folder' ? 'sources' : 'sources/coin.move'}
              onChange={(event) => { setDraft(event.target.value); setCreateError(''); }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setCreating(null);
                  setDraft('');
                  setCreateError('');
                }
              }}
              className="h-8 w-full rounded-md border px-2 text-[13px]"
              style={{ background: 'var(--color-surface)', color: 'var(--color-ink-strong)', borderColor: 'var(--color-hairline)' }}
            />
            {createError && <p className="mt-1 text-[12px]" style={{ color: 'var(--color-danger)' }}>{createError}</p>}
          </form>
        )}
        <TreeRows
          nodes={tree}
          depth={0}
          current={current}
          open={open}
          renaming={renaming}
          renameDraft={renameDraft}
          dropTarget={dropTarget}
          onToggle={toggle}
          onSelect={onSelect}
          onDelete={onDelete}
          onDuplicate={onDuplicate}
          onMove={onMove}
          onStartRename={(path) => { ignoreRenameBlur.current = false; setRenameError(''); setRenaming(path); setRenameDraft(fileName(path)); }}
          onRenameDraft={(value) => { setRenameError(''); setRenameDraft(value); }}
          onCommitRename={(from) => {
            if (ignoreRenameBlur.current) {
              ignoreRenameBlur.current = false;
              return;
            }
            const error = onRename(from, joinPath(parentPath(from), renameDraft.trim()));
            if (error) {
              setRenameError(error);
              return;
            }
            ignoreRenameBlur.current = true;
            setRenameError('');
            setRenaming(null);
          }}
          onCancelRename={() => { ignoreRenameBlur.current = true; setRenameError(''); setRenaming(null); }}
          onDropTarget={setDropTarget}
          renameError={renameError}
          problems={problems}
        />
      </div>
    </div>
  );
}
