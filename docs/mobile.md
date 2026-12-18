<!-- SPDX-License-Identifier: GPL-3.0-only -->

# Mobile

yp. changes layout at three widths. Under 768px is the phone layout. From 768px up the editor can split, the minimap is on, and panel edges can be dragged. At 1100px the guide and the preview dock beside the code instead of covering it. The Node runner stacks its own panes under 860px.

Use a phone for a short edit, a build, a deploy, or a call. Use a PC browser when you want several panes, Git beside the code, a docked guide, or Run in Node.

## Where a phone is usable

These flows are the same actions as on a desktop. The controls just move.

- Home: create a project, quick start, the guide list, and recent projects (rename, duplicate, remove). The three home cards stack.
- Connect GitHub, pick a repository, or paste a repo or folder URL. The import dialog is unchanged.
- Build and deploy. Both buttons stay on the bar, outside the menu. Mainnet still asks for a second tap. The phone label is **Confirm**.
- Test, Share, Guide, Interact, Preview, Run in Node, the wallet, the network, and Get Sui. They are inside the menu, which closes after you pick one.
- Edit one file. Lines wrap. Format still formats the open Move file.
- Call, dev inspect, and upgrade from the Interact drawer.
- Open a share link. The file list can collapse above the preview.

## Where a phone is limited

### Editor and panels

Under 768px the editor shows one pane. Tabs from every split are flattened into that row. Dragging a file does not open a second pane. The minimap is off. The Files, Output, Guide, and Interact resize grips are hidden, so you cannot drag those panels or double-click them to reset.

Files and Git share one overlay, up to 88% of the width, with a dimmed backdrop. It starts closed. Choosing a file closes it. You do not see the tree and the code at the same time.

The guide does not open on its own under 768px, including when you arrive from a tutorial link. It is a bottom sheet: at least 45% of the frame and at most 78%. From 768px to 1099px it floats over the editor. At 1100px and wider it docks.

Preview covers the editor under 1100px. At 1100px it docks on the right.

Interact has no edge tab under 768px. The drawer covers the editor and uses one column. The widen control exists only from 768px up.

Applying a guide checkpoint does not move the cursor into the file when the pointer is coarse, so the keyboard stays down.

### Git and GitHub import

Git is not a separate screen. It is the other tab of the files overlay, and the diff opens as a dialog on top of that. Commit, push, pull, branch, and publish still run. You cannot keep a diff and the editor on screen together under 768px.

GitHub import is not disabled. After a whole-repo import, browsing the tree means opening that overlay over the editor.

### Deploy

Deploy works. Output still opens, but you cannot drag it taller. The long mainnet sentence is the button's title. The visible label is Confirm.

### Run in Node

Run in Node always opens another tab. If the browser blocks it, yp. tells you to allow pop-ups.

Under 860px the runner puts the terminal and the preview in a stack. The terminal region is half the viewport height, then the preview.

On Android, iPhone, iPad, or another mobile browser, when `deviceMemory` is missing or 4 GB or less, the runner shows this note: phones often run out of memory while installing packages, and if the tab reloads, try a desktop browser.

If the runner tab is not cross-origin isolated, it says to use a recent desktop Chrome, Edge, Firefox, or Safari 16.4 or newer. Private windows and some in-app browsers block it. A boot that keeps failing says to use desktop Chrome, Edge, or Firefox.

## Use a PC browser instead

- More than one editor pane, or the guide and preview docked next to the code (1100px).
- Git, when you want the diff and the source visible together.
- Run in Node. The runner itself asks for a desktop browser when a phone is likely to run out of memory, and for desktop Chrome, Edge, Firefox, or Safari 16.4+ when the tab cannot isolate.
