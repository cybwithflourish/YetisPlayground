<!-- SPDX-License-Identifier: GPL-3.0-only -->

# Editor

The editor is a Monaco view with Move highlighting. It follows the site theme (Light, Dark, or Auto). Lines wrap. From 768px wide, a minimap is shown. Under that width the minimap is off.

## Files

The Files tab lists the project. From there you can add a file, add a folder, rename (double-click a name), duplicate, move, or delete. The download control saves into a folder you pick, or downloads a zip when that picker is missing.

On a wide screen, drag a file onto an edge of the editor to split a pane. You can open up to four panes, and drag the split to resize it. Under 768px there is one pane: every open tab is in a single row, and a drop does not split.

Click a compiler line in Output to jump to that file, line, and column. **Format** formats the open `.move` file.

## Layout

From 768px up you can drag the Files and Output edges. Double-click a grip to reset that panel. Sizes stay in this browser. Those grips are hidden under 768px, so the panels cannot be resized there.

The project name in the bar renames the project. On a phone, Rename and Duplicate are in the menu.

## Other panels

- **Guide** sits beside the editor at 1100px and wider, floats over it from 768px to 1099px, and opens as a bottom sheet under 768px. It does not open by itself on a phone.
- **Preview** appears when the project has a `frontend/` entry, such as Move + React. It docks on the right at 1100px and covers the editor below that.
- **Interact** is a drawer. On a phone it covers the editor. From 768px up you can widen it, and a wide drawer uses two columns.
- **Git** is the other tab in the files sidebar. See [Git](git.md).

> On a phone: one editor pane, no minimap, and no draggable panel edges. Files and Git open as an overlay (up to 88% of the width) and start closed. Picking a file closes the list so you can see the code. A PC is the better place to work in more than one file at once. See [Mobile](mobile.md).
