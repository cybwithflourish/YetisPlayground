// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  closePane,
  closeTab,
  countPanes,
  movePane,
  moveTab,
  dropZone,
  listPanes,
  openFile,
  placeTab,
  renameLayoutPaths,
  preferredSourceFile,
  restoreLayout,
  setSplitRatio,
  singlePane,
  tabLabel,
} from './editor-layout';

describe('editor layout', () => {
  it('splits a pane toward each side and stops at four', () => {
    let opened = openFile(singlePane('a.move', 'a'), 'a', 'b.move', 'right', 'b');
    opened = openFile(opened.layout, 'a', 'c.move', 'bottom', 'c');
    opened = openFile(opened.layout, 'b', 'd.move', 'bottom', 'd');
    assert.equal(countPanes(opened.layout), 4);
    assert.deepEqual(listPanes(opened.layout).map((pane) => pane.file), ['a.move', 'c.move', 'b.move', 'd.move']);

    const blocked = openFile(opened.layout, 'a', 'e.move', 'left', 'e');
    assert.equal(countPanes(blocked.layout), 4);
    assert.deepEqual(listPanes(blocked.layout).find((pane) => pane.id === 'a')?.tabs, ['a.move', 'e.move']);
    assert.equal(listPanes(blocked.layout).find((pane) => pane.id === 'a')?.file, 'e.move');
  });

  it('opens the next file as a tab in the same view', () => {
    const first = singlePane('checkout.move', 'main');
    const opened = openFile(first, 'main', 'errors.move', 'center', 'unused');
    assert.equal(opened.layout.kind, 'pane');
    assert.equal(countPanes(opened.layout), 1);
    assert.deepEqual(listPanes(opened.layout)[0]?.tabs, ['checkout.move', 'errors.move']);
    assert.equal(opened.activeId, 'main');
    assert.equal(listPanes(opened.layout)[0]?.file, 'errors.move');

    const back = openFile(opened.layout, 'main', 'checkout.move', 'center', 'unused');
    assert.deepEqual(listPanes(back.layout)[0]?.tabs, ['checkout.move', 'errors.move']);
    assert.equal(listPanes(back.layout)[0]?.file, 'checkout.move');
    assert.equal(openFile(back.layout, 'main', 'checkout.move', 'right', 'fresh').layout, back.layout);
  });

  it('closes a tab and keeps the one beside it', () => {
    const opened = openFile(singlePane('checkout.move', 'main'), 'main', 'errors.move', 'center', 'unused');
    const closed = closeTab(opened.layout, 'main', 'errors.move');
    assert.equal(closed.layout.kind, 'pane');
    assert.deepEqual(listPanes(closed.layout)[0]?.tabs, ['checkout.move']);
    assert.equal(listPanes(closed.layout)[0]?.file, 'checkout.move');
    assert.equal(closeTab(closed.layout, 'main', 'checkout.move').layout, closed.layout);
  });

  it('moves one tab into the other view and can split it back out', () => {
    const side = openFile(singlePane('left.move', 'left'), 'left', 'right.move', 'right', 'right');
    const joined = moveTab(side.layout, 'left', 'left.move', 'right', 'center', 'fresh');
    assert.equal(countPanes(joined.layout), 1);
    assert.deepEqual(listPanes(joined.layout)[0]?.tabs, ['right.move', 'left.move']);

    const split = moveTab(joined.layout, joined.activeId, 'left.move', joined.activeId, 'right', 'again');
    assert.equal(split.layout.kind, 'row');
    assert.deepEqual(listPanes(split.layout).map((pane) => pane.file), ['right.move', 'left.move']);
  });

  it('reorders tabs when one is dropped on another', () => {
    const opened = openFile(openFile(singlePane('a.move', 'main'), 'main', 'b.move', 'center', 'x').layout, 'main', 'c.move', 'center', 'y');
    const ordered = placeTab(opened.layout, 'main', 'c.move', 'main', 'a.move');
    assert.deepEqual(listPanes(ordered.layout)[0]?.tabs, ['c.move', 'a.move', 'b.move']);
  });

  it('focuses a file that is already open', () => {
    const split = openFile(singlePane('a.move', 'a'), 'a', 'b.move', 'top', 'b');
    const again = openFile(split.layout, 'a', 'b.move', 'right', 'c');
    assert.equal(again.activeId, 'b');
    assert.equal(countPanes(again.layout), 2);
  });

  it('moves a bottom pane to the right of the one above it', () => {
    const stacked = openFile(singlePane('top.move', 'top'), 'top', 'bottom.move', 'bottom', 'bottom');
    const moved = movePane(stacked.layout, 'bottom', 'top', 'right');
    assert.equal(moved.layout.kind, 'row');
    assert.deepEqual(listPanes(moved.layout).map((pane) => pane.file), ['top.move', 'bottom.move']);
    assert.equal(moved.activeId, 'bottom');
  });

  it('moves a left pane under the right one and swaps on the center', () => {
    const sideBySide = openFile(singlePane('left.move', 'left'), 'left', 'right.move', 'right', 'right');
    const under = movePane(sideBySide.layout, 'left', 'right', 'bottom');
    assert.equal(under.layout.kind, 'column');
    assert.deepEqual(listPanes(under.layout).map((pane) => pane.file), ['right.move', 'left.move']);

    const swapped = movePane(sideBySide.layout, 'left', 'right', 'center');
    assert.deepEqual(listPanes(swapped.layout).map((pane) => pane.file), ['right.move', 'left.move']);
    assert.equal(swapped.layout.kind, 'row');
    assert.equal(movePane(sideBySide.layout, 'left', 'left', 'right').layout, sideBySide.layout);
  });

  it('closes a pane and keeps its neighbor', () => {
    const split = openFile(singlePane('a.move', 'a'), 'a', 'b.move', 'right', 'b');
    const closed = closePane(split.layout, 'b');
    assert.equal(countPanes(closed.layout), 1);
    assert.equal(closed.activeId, 'a');
    assert.equal(closePane(closed.layout, 'a').layout, closed.layout);
  });

  it('clamps a split ratio', () => {
    const split = openFile(singlePane('a.move', 'a'), 'a', 'b.move', 'left', 'b');
    const splitId = split.layout.kind === 'pane' ? '' : split.layout.id;
    const resized = setSplitRatio(split.layout, splitId, 0.95);
    assert.equal(resized.kind === 'pane' ? 0 : resized.ratio, 0.8);
  });

  it('picks the nearest edge and the center', () => {
    assert.equal(dropZone(10, 50, 100, 100, true), 'left');
    assert.equal(dropZone(90, 50, 100, 100, true), 'right');
    assert.equal(dropZone(50, 8, 100, 100, true), 'top');
    assert.equal(dropZone(50, 90, 100, 100, true), 'bottom');
    assert.equal(dropZone(50, 50, 100, 100, true), 'center');
    assert.equal(dropZone(5, 5, 100, 100, true), 'left');
    assert.equal(dropZone(5, 5, 100, 100, false), 'center');
  });

  it('shows the folder when two open files share a name', () => {
    const open = ['sources/checkout.move', 'tests/checkout.move'];
    assert.equal(tabLabel('sources/checkout.move', open), 'sources/checkout.move');
    assert.equal(tabLabel('sources/treasury.move', ['sources/treasury.move']), 'treasury.move');
  });

  it('opens a sources module when the project has not chosen a file', () => {
    assert.equal(preferredSourceFile(['Move.toml', 'sources/hello.move', 'tests/hello.move']), 'sources/hello.move');
    const restored = restoreLayout(undefined, ['Move.toml', 'sources/hello.move']);
    assert.equal(restored.file, 'sources/hello.move');
  });

  it('drops a saved pane whose file is gone', () => {
    const split = openFile(singlePane('sources/a.move', 'a'), 'a', 'sources/b.move', 'right', 'b');
    const restored = restoreLayout(split.layout, ['sources/b.move'], 'sources/a.move', 'a');
    assert.deepEqual(listPanes(restored.layout), [{ id: 'b', file: 'sources/b.move', tabs: ['sources/b.move'] }]);
    assert.equal(restored.file, 'sources/b.move');
  });

  it('reads an older layout that stored one file per pane', () => {
    const restored = restoreLayout({ kind: 'pane', id: 'saved', file: 'Move.toml' }, ['Move.toml', 'sources/a.move'], 'sources/a.move', 'saved');
    assert.deepEqual(listPanes(restored.layout)[0]?.tabs, ['Move.toml']);
    assert.equal(restored.file, 'Move.toml');
  });

  it('keeps a renamed file in the open tab', () => {
    const open = openFile(singlePane('sources/hello.move', 'a'), 'a', 'Move.toml', 'center', 'a');
    const renamed = renameLayoutPaths(open.layout, new Map([['sources/hello.move', 'sources/coin.move']]));
    assert.deepEqual(listPanes(renamed)[0]?.tabs, ['sources/coin.move', 'Move.toml']);
  });
});
