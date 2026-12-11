// SPDX-License-Identifier: GPL-3.0-only

export const FILE_DRAG_TYPE = 'application/x-yeti-file';
export const PANE_DRAG_TYPE = 'application/x-yeti-pane';
export const MAX_EDITOR_PANES = 4;

export type DropEdge = 'left' | 'right' | 'top' | 'bottom' | 'center';

export type EditorPane = { kind: 'pane'; id: string; tabs: string[]; active: string };

export type EditorNode =
  | EditorPane
  | { kind: 'row' | 'column'; id: string; ratio: number; first: EditorNode; second: EditorNode };

export function singlePane(file: string, id = 'pane-1'): EditorPane {
  return { kind: 'pane', id, tabs: file ? [file] : [], active: file };
}

export function countPanes(node: EditorNode): number {
  if (node.kind === 'pane') return 1;
  return countPanes(node.first) + countPanes(node.second);
}

export function listPanes(node: EditorNode): { id: string; file: string; tabs: string[] }[] {
  if (node.kind === 'pane') return [{ id: node.id, file: node.active, tabs: node.tabs }];
  return [...listPanes(node.first), ...listPanes(node.second)];
}

/** Keep open tabs pointed at a file after it is renamed or moved. */
export function renameLayoutPaths(node: EditorNode, renames: ReadonlyMap<string, string>): EditorNode {
  if (renames.size === 0) return node;
  if (node.kind === 'pane') {
    const tabs = node.tabs.map((tab) => renames.get(tab) ?? tab);
    const active = renames.get(node.active) ?? node.active;
    if (active === node.active && tabs.every((tab, index) => tab === node.tabs[index])) return node;
    return { ...node, tabs, active };
  }
  const first = renameLayoutPaths(node.first, renames);
  const second = renameLayoutPaths(node.second, renames);
  if (first === node.first && second === node.second) return node;
  return { ...node, first, second };
}

export function paneFile(node: EditorNode, paneId: string): string {
  return findPane(node, paneId)?.active ?? listPanes(node)[0]?.file ?? '';
}

export function tabLabel(file: string, openFiles: readonly string[]): string {
  const parts = file.split('/').filter(Boolean);
  const name = parts[parts.length - 1] ?? file;
  const duplicates = openFiles.filter((item) => (item.split('/').filter(Boolean).pop() ?? item) === name);
  if (duplicates.length < 2) return name;
  return parts.length > 1 ? parts.slice(-2).join('/') : name;
}

export function dropZone(offsetX: number, offsetY: number, width: number, height: number, canSplit: boolean): DropEdge {
  if (!canSplit || width <= 0 || height <= 0) return 'center';
  const px = offsetX / width;
  const py = offsetY / height;
  const band = 0.26;
  const candidates: { edge: DropEdge; distance: number }[] = [];
  if (px < band) candidates.push({ edge: 'left', distance: px });
  if (px > 1 - band) candidates.push({ edge: 'right', distance: 1 - px });
  if (py < band) candidates.push({ edge: 'top', distance: py });
  if (py > 1 - band) candidates.push({ edge: 'bottom', distance: 1 - py });
  if (candidates.length === 0) return 'center';
  candidates.sort((a, b) => a.distance - b.distance);
  return candidates[0].edge;
}

/** Open a file in the focused pane. The center adds a tab. An edge splits out a new pane. */
export function openFile(
  node: EditorNode,
  paneId: string,
  file: string,
  edge: DropEdge,
  newId: string,
): { layout: EditorNode; activeId: string } {
  const existing = findPaneByFile(node, file);
  if (existing) {
    if (existing.active === file) return { layout: node, activeId: existing.id };
    return { layout: mapPane(node, existing.id, (pane) => ({ ...pane, active: file })), activeId: existing.id };
  }
  if (edge === 'center' || countPanes(node) >= MAX_EDITOR_PANES) {
    return { layout: mapPane(node, paneId, (pane) => addTab(pane, file)), activeId: paneId };
  }
  const layout = mapPane(node, paneId, (pane) => splitAround(pane, edge, file, newId));
  return { layout, activeId: newId };
}

export function activateTab(node: EditorNode, paneId: string, file: string): EditorNode {
  return mapPane(node, paneId, (pane) => (pane.tabs.includes(file) ? { ...pane, active: file } : pane));
}

/** Close one tab. The last tab of a split closes that pane. The last tab of the last pane stays. */
export function closeTab(node: EditorNode, paneId: string, file: string): { layout: EditorNode; activeId: string } {
  const pane = findPane(node, paneId);
  if (!pane || !pane.tabs.includes(file)) return { layout: node, activeId: paneId };
  if (pane.tabs.length === 1) return closePane(node, paneId);
  const tabs = pane.tabs.filter((tab) => tab !== file);
  const active = pane.active === file ? neighbor(pane.tabs, file) : pane.active;
  return { layout: mapPane(node, paneId, () => ({ ...pane, tabs, active })), activeId: paneId };
}

/** Drop a dragged tab on an edge or the center of a pane. */
export function moveTab(
  node: EditorNode,
  fromId: string,
  file: string,
  toId: string,
  edge: DropEdge,
  newId: string,
): { layout: EditorNode; activeId: string } {
  const from = findPane(node, fromId);
  const to = findPane(node, toId);
  if (!from || !to || !from.tabs.includes(file)) return { layout: node, activeId: fromId };
  if (fromId === toId) {
    if (edge === 'center' || from.tabs.length < 2) return { layout: node, activeId: fromId };
    const rest = detachTab(node, fromId, file);
    return { layout: mapPane(rest, fromId, (pane) => splitAround(pane, edge, file, newId)), activeId: newId };
  }
  const detached = detachTab(node, fromId, file);
  if (!findPane(detached, toId)) return { layout: node, activeId: fromId };
  if (edge === 'center') {
    return { layout: mapPane(detached, toId, (pane) => addTab(pane, file)), activeId: toId };
  }
  const paneId = findPane(detached, fromId) ? newId : fromId;
  return { layout: mapPane(detached, toId, (pane) => splitAround(pane, edge, file, paneId)), activeId: paneId };
}

/** Drop a dragged tab onto another tab to reorder, or to move it into that pane. */
export function placeTab(
  node: EditorNode,
  fromId: string,
  file: string,
  toId: string,
  beforeFile: string,
): { layout: EditorNode; activeId: string } {
  const from = findPane(node, fromId);
  const to = findPane(node, toId);
  if (!from || !to || !from.tabs.includes(file) || !to.tabs.includes(beforeFile)) {
    return { layout: node, activeId: fromId };
  }
  if (fromId === toId) return { layout: reorderTab(node, fromId, file, beforeFile), activeId: fromId };
  const detached = detachTab(node, fromId, file);
  if (!findPane(detached, toId)) return { layout: node, activeId: fromId };
  return { layout: mapPane(detached, toId, (pane) => insertTab(pane, file, beforeFile)), activeId: toId };
}

/** Lift an open pane and place it on an edge of another pane. The center swaps the two groups. */
export function movePane(node: EditorNode, fromId: string, toId: string, edge: DropEdge): { layout: EditorNode; activeId: string } {
  if (fromId === toId) return { layout: node, activeId: fromId };
  const from = findPane(node, fromId);
  const to = findPane(node, toId);
  if (!from || !to) return { layout: node, activeId: fromId };
  if (edge === 'center') {
    const layout = mapPane(
      mapPane(node, fromId, (pane) => ({ ...pane, tabs: [...to.tabs], active: to.active })),
      toId,
      (pane) => ({ ...pane, tabs: [...from.tabs], active: from.active }),
    );
    return { layout, activeId: fromId };
  }
  const removed = collapse(node, fromId);
  const moved: EditorPane = { ...from, tabs: [...from.tabs] };
  const layout = mapPane(removed, toId, (pane) => splitWith(pane, edge, moved));
  return { layout, activeId: fromId };
}

export function closePane(node: EditorNode, paneId: string): { layout: EditorNode; activeId: string } {
  if (countPanes(node) <= 1) {
    const only = listPanes(node)[0];
    return { layout: node, activeId: only.id };
  }
  const sibling = siblingOf(node, paneId);
  const layout = collapse(node, paneId);
  const activeId = sibling ? listPanes(sibling)[0].id : listPanes(layout)[0].id;
  return { layout, activeId };
}

export function setSplitRatio(node: EditorNode, splitId: string, ratio: number): EditorNode {
  const clamped = Math.min(0.8, Math.max(0.2, ratio));
  if (node.kind === 'pane') return node;
  if (node.id === splitId) return { ...node, ratio: clamped };
  return {
    ...node,
    first: setSplitRatio(node.first, splitId, ratio),
    second: setSplitRatio(node.second, splitId, ratio),
  };
}

/** Prefer a module under sources/ when nothing has been opened yet. */
export function preferredSourceFile(files: readonly string[]): string {
  const move = files.filter((file) => file.endsWith('.move'));
  const sources = move.filter((file) => file.split('/').filter(Boolean)[0] === 'sources');
  const pool = (sources.length > 0 ? sources : move).slice().sort((a, b) => a.localeCompare(b));
  if (pool[0]) return pool[0];
  if (files.includes('Move.toml')) return 'Move.toml';
  return files[0] ?? '';
}

export function restoreLayout(
  raw: unknown,
  files: readonly string[],
  activeFile?: string,
  activePane?: string,
): { layout: EditorNode; activeId: string; file: string } {
  const available = new Set(files);
  const parsed = parseNode(raw);
  const pruned = parsed ? pruneMissing(parsed, available) : null;
  const explicit = activeFile && available.has(activeFile) ? activeFile : '';
  const fallback = explicit || preferredSourceFile(files);
  const layout = pruned && countPanes(pruned) > 0 ? pruned : singlePane(fallback);
  const panes = listPanes(layout);
  const active = panes.find((pane) => pane.id === activePane) ?? panes.find((pane) => pane.tabs.includes(activeFile ?? '')) ?? panes[0];
  const file = active.tabs.includes(activeFile ?? '') ? activeFile ?? active.file : active.file;
  const restored = file === active.file ? layout : activateTab(layout, active.id, file);
  return { layout: restored, activeId: active.id, file: paneFile(restored, active.id) };
}

function addTab(pane: EditorPane, file: string): EditorPane {
  if (pane.tabs.includes(file)) return { ...pane, active: file };
  return { ...pane, tabs: [...pane.tabs, file], active: file };
}

function insertTab(pane: EditorPane, file: string, before: string): EditorPane {
  const tabs = pane.tabs.filter((tab) => tab !== file);
  const index = tabs.indexOf(before);
  if (index < 0) tabs.push(file);
  else tabs.splice(index, 0, file);
  return { ...pane, tabs, active: file };
}

function reorderTab(node: EditorNode, paneId: string, file: string, before: string): EditorNode {
  if (file === before) return node;
  return mapPane(node, paneId, (pane) => insertTab(pane, file, before));
}

function neighbor(tabs: readonly string[], file: string): string {
  const index = tabs.indexOf(file);
  return tabs[index + 1] ?? tabs[index - 1] ?? tabs[0];
}

function detachTab(node: EditorNode, paneId: string, file: string): EditorNode {
  const pane = findPane(node, paneId);
  if (!pane) return node;
  if (pane.tabs.length <= 1) return collapse(node, paneId);
  const tabs = pane.tabs.filter((tab) => tab !== file);
  const active = pane.active === file ? neighbor(pane.tabs, file) : pane.active;
  return mapPane(node, paneId, () => ({ ...pane, tabs, active }));
}

function splitAround(pane: EditorPane, edge: Exclude<DropEdge, 'center'>, file: string, newId: string): EditorNode {
  return splitWith(pane, edge, singlePane(file, newId));
}

function splitWith(pane: EditorPane, edge: Exclude<DropEdge, 'center'>, added: EditorPane): EditorNode {
  const id = `split-${added.id}`;
  if (edge === 'left') return { kind: 'row', id, ratio: 0.5, first: added, second: pane };
  if (edge === 'right') return { kind: 'row', id, ratio: 0.5, first: pane, second: added };
  if (edge === 'top') return { kind: 'column', id, ratio: 0.5, first: added, second: pane };
  return { kind: 'column', id, ratio: 0.5, first: pane, second: added };
}

function mapPane(node: EditorNode, paneId: string, replace: (pane: EditorPane) => EditorNode): EditorNode {
  if (node.kind === 'pane') return node.id === paneId ? replace(node) : node;
  return {
    ...node,
    first: mapPane(node.first, paneId, replace),
    second: mapPane(node.second, paneId, replace),
  };
}

function findPane(node: EditorNode, paneId: string): EditorPane | null {
  if (node.kind === 'pane') return node.id === paneId ? node : null;
  return findPane(node.first, paneId) ?? findPane(node.second, paneId);
}

function findPaneByFile(node: EditorNode, file: string): EditorPane | null {
  if (node.kind === 'pane') return node.tabs.includes(file) ? node : null;
  return findPaneByFile(node.first, file) ?? findPaneByFile(node.second, file);
}

function containsPane(node: EditorNode, paneId: string): boolean {
  return listPanes(node).some((pane) => pane.id === paneId);
}

function siblingOf(node: EditorNode, paneId: string): EditorNode | null {
  if (node.kind === 'pane') return null;
  if (node.first.kind === 'pane' && node.first.id === paneId) return node.second;
  if (node.second.kind === 'pane' && node.second.id === paneId) return node.first;
  return siblingOf(node.first, paneId) ?? siblingOf(node.second, paneId);
}

function collapse(node: EditorNode, paneId: string): EditorNode {
  if (node.kind === 'pane') return node;
  if (node.first.kind === 'pane' && node.first.id === paneId) return node.second;
  if (node.second.kind === 'pane' && node.second.id === paneId) return node.first;
  if (containsPane(node.first, paneId)) return { ...node, first: collapse(node.first, paneId) };
  if (containsPane(node.second, paneId)) return { ...node, second: collapse(node.second, paneId) };
  return node;
}

function pruneMissing(node: EditorNode, files: Set<string>): EditorNode | null {
  if (node.kind === 'pane') {
    const tabs = node.tabs.filter((file) => files.has(file));
    if (!tabs.length) return null;
    const active = tabs.includes(node.active) ? node.active : tabs[0];
    return { ...node, tabs, active };
  }
  const first = pruneMissing(node.first, files);
  const second = pruneMissing(node.second, files);
  if (first && second) return { ...node, first, second };
  return first ?? second;
}

function parseNode(raw: unknown, depth = 0): EditorNode | null {
  if (depth > 4 || !raw || typeof raw !== 'object') return null;
  const node = raw as Partial<EditorNode> & { file?: unknown; tabs?: unknown; active?: unknown };
  if (node.kind === 'pane' && typeof node.id === 'string' && node.id) {
    const listed = Array.isArray(node.tabs) ? node.tabs.filter((item): item is string => typeof item === 'string' && item.length > 0) : [];
    const legacy = typeof node.file === 'string' && node.file ? [node.file] : [];
    const tabs = [...new Set(listed.length ? listed : legacy)];
    if (!tabs.length) return null;
    const active = typeof node.active === 'string' && tabs.includes(node.active) ? node.active : tabs[0];
    return { kind: 'pane', id: node.id, tabs, active };
  }
  if ((node.kind === 'row' || node.kind === 'column') && typeof node.id === 'string' && node.id) {
    const first = parseNode(node.first, depth + 1);
    const second = parseNode(node.second, depth + 1);
    if (!first || !second) return null;
    const ratio = typeof node.ratio === 'number' && Number.isFinite(node.ratio) ? node.ratio : 0.5;
    const parsed: EditorNode = { kind: node.kind, id: node.id, ratio, first, second };
    return countPanes(parsed) <= MAX_EDITOR_PANES ? parsed : null;
  }
  return null;
}
