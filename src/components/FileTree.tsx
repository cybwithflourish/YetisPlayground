// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useEffect, useMemo, useState } from 'react';
import { FILE_DRAG_TYPE } from '@/lib/editor-layout';

interface FileTreeProps {
  files: string[];
  current: string;
  onSelect: (path: string) => void;
  onCollapse: () => void;
  problems?: ReadonlySet<string>;
}

interface TreeNode {
  name: string;
  path: string;
  file: boolean;
  children: TreeNode[];
}

export function buildTree(files: string[]): TreeNode[] {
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
  onToggle,
  onSelect,
  problems,
}: {
  nodes: TreeNode[];
  depth: number;
  current: string;
  open: Set<string>;
  onToggle: (path: string) => void;
  onSelect: (path: string) => void;
  problems?: ReadonlySet<string>;
}) {
  return (
    <>
      {nodes.map((node) => {
        const expanded = open.has(node.path);
        const selected = node.file && node.path === current;
        return (
          <div key={node.path}>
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
              className="w-full flex items-center gap-1.5 pr-2 py-1 rounded-md text-left"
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
            {!node.file && expanded && (
              <TreeRows
                nodes={node.children}
                depth={depth + 1}
                current={current}
                open={open}
                onToggle={onToggle}
                onSelect={onSelect}
                problems={problems}
              />
            )}
          </div>
        );
      })}
    </>
  );
}

export default function FileTree({ files, current, onSelect, onCollapse, problems }: FileTreeProps) {
  const tree = useMemo(() => buildTree(files), [files]);
  const [open, setOpen] = useState<Set<string>>(() => defaultOpen(files, current));

  useEffect(() => {
    setOpen((previous) => {
      const next = new Set(previous);
      for (const parent of parentsOf(current)) next.add(parent);
      return next;
    });
  }, [current]);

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
        <button
          type="button"
          aria-label="Hide files"
          onClick={onCollapse}
          className="h-6 w-6 inline-flex items-center justify-center rounded-md hover:bg-[var(--color-surface-2)]"
          style={{ color: 'var(--color-ink-subtle)' }}
        >
          <Chevron direction="left" />
        </button>
      </div>
      <div className="flex-1 overflow-auto px-2 pb-3">
        <TreeRows nodes={tree} depth={0} current={current} open={open} onToggle={toggle} onSelect={onSelect} problems={problems} />
      </div>
    </div>
  );
}
