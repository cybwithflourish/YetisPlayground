// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import MoveEditor from '@/components/MoveEditor';
import Sash from '@/components/Sash';
import {
  FILE_DRAG_TYPE,
  PANE_DRAG_TYPE,
  dropZone,
  listPanes,
  tabLabel,
  type DropEdge,
  type EditorNode,
} from '@/lib/editor-layout';
import type { MoveDiagnostic } from '@/lib/move-diagnostics';

interface EditorGridProps {
  node: EditorNode;
  wide: boolean;
  activeId: string;
  files: Record<string, string>;
  diagnostics: MoveDiagnostic[];
  reveal: { file: string; line: number; column: number; id: number } | null;
  onFocus: (paneId: string) => void;
  onActivate: (paneId: string, file: string) => void;
  onChange: (file: string, value: string | undefined) => void;
  onCloseTab: (paneId: string, file: string) => void;
  onDropFile: (paneId: string, edge: DropEdge, file: string) => void;
  onMoveTab: (fromId: string, file: string, toId: string, edge: DropEdge) => void;
  onPlaceTab: (fromId: string, file: string, toId: string, beforeFile: string) => void;
  onRatio: (splitId: string, ratio: number) => void;
}

export default function EditorGrid(props: EditorGridProps) {
  const [dragKind, setDragKind] = useState<'file' | 'pane' | null>(null);
  const panes = listPanes(props.node);
  const openFiles = panes.flatMap((pane) => pane.tabs);
  const dragging = dragKind !== null;

  useEffect(() => {
    const start = (event: DragEvent) => {
      const types = event.dataTransfer?.types;
      if (!types) return;
      if (types.includes(PANE_DRAG_TYPE)) setDragKind('pane');
      else if (types.includes(FILE_DRAG_TYPE)) setDragKind('file');
    };
    const end = () => setDragKind(null);
    window.addEventListener('dragstart', start);
    window.addEventListener('dragend', end);
    window.addEventListener('drop', end);
    return () => {
      window.removeEventListener('dragstart', start);
      window.removeEventListener('dragend', end);
      window.removeEventListener('drop', end);
    };
  }, []);

  if (!props.wide) {
    const active = panes.find((pane) => pane.id === props.activeId) ?? panes[0];
    const tabs = panes.flatMap((pane) => pane.tabs.map((file) => ({ paneId: pane.id, file })));
    return (
      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
        <TabRow>
          {tabs.map((tab) => (
            <FileTab
              key={`${tab.paneId}:${tab.file}`}
              paneId={tab.paneId}
              file={tab.file}
              label={tabLabel(tab.file, openFiles)}
              active={tab.paneId === active?.id && tab.file === active.file}
              closable={tabs.length > 1}
              onFocus={() => props.onActivate(tab.paneId, tab.file)}
              onClose={() => props.onCloseTab(tab.paneId, tab.file)}
              onPlaceTab={props.onPlaceTab}
              onDropFile={props.onDropFile}
            />
          ))}
        </TabRow>
        {active && (
          <PaneBody
            paneId={active.id}
            file={active.file}
            files={props.files}
            diagnostics={props.diagnostics}
            reveal={props.reveal}
            dragging={dragging}
            canSplit={false}
            reposition={false}
            onDropFile={props.onDropFile}
            onMoveTab={(fromId, file) => props.onActivate(fromId, file)}
            onChange={props.onChange}
          />
        )}
      </div>
    );
  }

  return (
    <SplitNode
      node={props.node}
      activeId={props.activeId}
      files={props.files}
      diagnostics={props.diagnostics}
      reveal={props.reveal}
      dragging={dragging}
      canSplit={panes.length < 4}
      openFiles={openFiles}
      paneCount={panes.length}
      onFocus={props.onFocus}
      onActivate={props.onActivate}
      onChange={props.onChange}
      onCloseTab={props.onCloseTab}
      onDropFile={props.onDropFile}
      onMoveTab={props.onMoveTab}
      onPlaceTab={props.onPlaceTab}
      onRatio={props.onRatio}
    />
  );
}

function TabRow({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const row = ref.current;
    if (!row) return;
    // A mouse wheel scrolls the strip sideways, so tabs past the edge stay reachable
    // without a visible scrollbar.
    const onWheel = (event: WheelEvent) => {
      if (row.scrollWidth <= row.clientWidth || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      row.scrollLeft += event.deltaY;
      event.preventDefault();
    };
    row.addEventListener('wheel', onWheel, { passive: false });
    return () => row.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    const row = ref.current;
    const active = row?.querySelector<HTMLElement>('[data-active-tab="true"]');
    if (!row || !active) return;
    // Keep the active tab in view. Only the strip scrolls, never its ancestors.
    const left = active.offsetLeft - row.offsetLeft;
    const right = left + active.offsetWidth;
    if (left < row.scrollLeft) row.scrollLeft = left - 8;
    else if (right > row.scrollLeft + row.clientWidth) row.scrollLeft = right - row.clientWidth + 8;
  });

  return (
    <div
      ref={ref}
      role="tablist"
      className="tabs-scroll flex h-9 shrink-0 items-end gap-1 px-2"
      style={{ boxShadow: 'inset 0 -1px 0 var(--color-hairline)' }}
    >
      {children}
    </div>
  );
}

function SplitNode({
  node,
  activeId,
  files,
  diagnostics,
  reveal,
  dragging,
  canSplit,
  openFiles,
  paneCount,
  onFocus,
  onActivate,
  onChange,
  onCloseTab,
  onDropFile,
  onMoveTab,
  onPlaceTab,
  onRatio,
}: {
  node: EditorNode;
  activeId: string;
  files: Record<string, string>;
  diagnostics: MoveDiagnostic[];
  reveal: EditorGridProps['reveal'];
  dragging: boolean;
  canSplit: boolean;
  openFiles: string[];
  paneCount: number;
  onFocus: (paneId: string) => void;
  onActivate: (paneId: string, file: string) => void;
  onChange: (file: string, value: string | undefined) => void;
  onCloseTab: (paneId: string, file: string) => void;
  onDropFile: (paneId: string, edge: DropEdge, file: string) => void;
  onMoveTab: (fromId: string, file: string, toId: string, edge: DropEdge) => void;
  onPlaceTab: (fromId: string, file: string, toId: string, beforeFile: string) => void;
  onRatio: (splitId: string, ratio: number) => void;
}) {
  const frameRef = useRef<HTMLDivElement>(null);

  if (node.kind === 'pane') {
    const closable = node.tabs.length > 1 || paneCount > 1;
    return (
      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col" onMouseDown={() => onFocus(node.id)}>
        <TabRow>
          {node.tabs.map((file) => (
            <FileTab
              key={file}
              paneId={node.id}
              file={file}
              label={tabLabel(file, openFiles)}
              active={file === node.active}
              closable={closable}
              onFocus={() => onActivate(node.id, file)}
              onClose={() => onCloseTab(node.id, file)}
              onPlaceTab={onPlaceTab}
              onDropFile={onDropFile}
            />
          ))}
        </TabRow>
        <PaneBody
          paneId={node.id}
          file={node.active}
          files={files}
          diagnostics={diagnostics}
          reveal={reveal}
          dragging={dragging}
          canSplit={canSplit}
          reposition
          onDropFile={onDropFile}
          onMoveTab={onMoveTab}
          onChange={onChange}
        />
      </div>
    );
  }

  const row = node.kind === 'row';
  const childProps = {
    activeId,
    files,
    diagnostics,
    reveal,
    dragging,
    canSplit,
    openFiles,
    paneCount,
    onFocus,
    onActivate,
    onChange,
    onCloseTab,
    onDropFile,
    onMoveTab,
    onPlaceTab,
    onRatio,
  };

  return (
    <div
      ref={frameRef}
      className="grid h-full min-h-0 min-w-0 flex-1 overflow-hidden [&>*]:min-h-0 [&>*]:min-w-0"
      style={row
        ? { gridTemplateColumns: `${node.ratio}fr 8px ${1 - node.ratio}fr` }
        : { gridTemplateRows: `${node.ratio}fr 8px ${1 - node.ratio}fr` }}
    >
      <SplitNode node={node.first} {...childProps} />
      <Sash
        axis={row ? 'x' : 'y'}
        label="Resize editors"
        onMove={(delta) => {
          const bounds = frameRef.current?.getBoundingClientRect();
          const size = row ? bounds?.width ?? 1 : bounds?.height ?? 1;
          onRatio(node.id, node.ratio + delta / size);
        }}
        onReset={() => onRatio(node.id, 0.5)}
      />
      <SplitNode node={node.second} {...childProps} />
    </div>
  );
}

function FileTab({
  paneId,
  file,
  label,
  active,
  closable,
  onFocus,
  onClose,
  onPlaceTab,
  onDropFile,
}: {
  paneId: string;
  file: string;
  label: string;
  active: boolean;
  closable: boolean;
  onFocus: () => void;
  onClose: () => void;
  onPlaceTab: (fromId: string, file: string, toId: string, beforeFile: string) => void;
  onDropFile: (paneId: string, edge: DropEdge, file: string) => void;
}) {
  return (
    <div
      data-active-tab={active ? 'true' : undefined}
      className="flex h-8 w-fit max-w-[16rem] min-w-0 shrink-0 items-center gap-0.5 border-b-2 pl-2 pr-1"
      style={{ borderColor: active ? 'var(--color-accent)' : 'transparent' }}
      onDragOver={(event) => {
        if (!draggedKind(event.dataTransfer.types)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
      }}
      onDrop={(event) => {
        const kind = draggedKind(event.dataTransfer.types);
        if (!kind) return;
        event.preventDefault();
        if (kind === 'pane') {
          const dragged = readTabDrag(event.dataTransfer.getData(PANE_DRAG_TYPE));
          if (dragged) onPlaceTab(dragged.paneId, dragged.file, paneId, file);
          return;
        }
        const dropped = event.dataTransfer.getData(FILE_DRAG_TYPE);
        if (dropped) onDropFile(paneId, 'center', dropped);
      }}
    >
      <button
        type="button"
        draggable
        title={file}
        onDragStart={(event) => {
          event.dataTransfer.setData(PANE_DRAG_TYPE, `${paneId}\n${file}`);
          event.dataTransfer.effectAllowed = 'move';
        }}
        onClick={onFocus}
        className="min-w-0 cursor-grab truncate text-left text-[13px] active:cursor-grabbing"
        style={{ color: active ? 'var(--color-ink-strong)' : 'var(--color-ink-subtle)' }}
      >
        {label}
      </button>
      {closable && (
        <button
          type="button"
          aria-label={`Close ${label}`}
          onClick={onClose}
          className="h-5 w-5 shrink-0 rounded text-[14px] leading-none hover:bg-[var(--color-surface-2)]"
          style={{ color: 'var(--color-ink-subtle)' }}
        >
          ×
        </button>
      )}
    </div>
  );
}

function PaneBody({
  paneId,
  file,
  files,
  diagnostics,
  reveal,
  dragging,
  canSplit,
  reposition,
  onDropFile,
  onMoveTab,
  onChange,
}: {
  paneId: string;
  file: string;
  files: Record<string, string>;
  diagnostics: MoveDiagnostic[];
  reveal: EditorGridProps['reveal'];
  dragging: boolean;
  canSplit: boolean;
  reposition: boolean;
  onDropFile: (paneId: string, edge: DropEdge, file: string) => void;
  onMoveTab: (fromId: string, file: string, toId: string, edge: DropEdge) => void;
  onChange: (file: string, value: string | undefined) => void;
}) {
  const [zone, setZone] = useState<DropEdge | null>(null);

  return (
    <div className="relative min-h-0 flex-1">
      <MoveEditor
        path={file || 'untitled.move'}
        value={files[file] ?? ''}
        onChange={(value) => onChange(file, value)}
        diagnostics={diagnostics}
        reveal={reveal}
      />
      {dragging && (
        <div
          className="absolute inset-0 z-10"
          onDragOver={(event) => {
            const kind = draggedKind(event.dataTransfer.types);
            if (!kind) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = kind === 'pane' ? 'move' : 'copy';
            const bounds = event.currentTarget.getBoundingClientRect();
            const edges = kind === 'pane' ? reposition : canSplit;
            setZone(dropZone(event.clientX - bounds.left, event.clientY - bounds.top, bounds.width, bounds.height, edges));
          }}
          onDragLeave={(event) => {
            if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
            setZone(null);
          }}
          onDrop={(event) => {
            const kind = draggedKind(event.dataTransfer.types);
            if (!kind) return;
            event.preventDefault();
            const bounds = event.currentTarget.getBoundingClientRect();
            const edges = kind === 'pane' ? reposition : canSplit;
            const edge = dropZone(event.clientX - bounds.left, event.clientY - bounds.top, bounds.width, bounds.height, edges);
            setZone(null);
            if (kind === 'pane') {
              const dragged = readTabDrag(event.dataTransfer.getData(PANE_DRAG_TYPE));
              if (dragged) onMoveTab(dragged.paneId, dragged.file, paneId, edge);
              return;
            }
            const dropped = event.dataTransfer.getData(FILE_DRAG_TYPE);
            if (dropped) onDropFile(paneId, edge, dropped);
          }}
        >
          {zone && <DropHighlight zone={zone} />}
        </div>
      )}
    </div>
  );
}

function readTabDrag(value: string): { paneId: string; file: string } | null {
  const breakAt = value.indexOf('\n');
  if (breakAt <= 0) return null;
  const paneId = value.slice(0, breakAt);
  const file = value.slice(breakAt + 1);
  if (!file) return null;
  return { paneId, file };
}

function draggedKind(types: readonly string[]): 'file' | 'pane' | null {
  if (types.includes(PANE_DRAG_TYPE)) return 'pane';
  if (types.includes(FILE_DRAG_TYPE)) return 'file';
  return null;
}

function DropHighlight({ zone }: { zone: DropEdge }) {
  const style: CSSProperties = {
    background: 'color-mix(in srgb, var(--color-accent) 28%, transparent)',
  };
  if (zone === 'left') Object.assign(style, { left: 0, top: 0, bottom: 0, width: '50%' });
  else if (zone === 'right') Object.assign(style, { right: 0, top: 0, bottom: 0, width: '50%' });
  else if (zone === 'top') Object.assign(style, { left: 0, right: 0, top: 0, height: '50%' });
  else if (zone === 'bottom') Object.assign(style, { left: 0, right: 0, bottom: 0, height: '50%' });
  else Object.assign(style, { inset: 8 });

  return <div className="pointer-events-none absolute rounded-md" style={style} />;
}
