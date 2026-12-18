<!-- SPDX-License-Identifier: GPL-3.0-only -->

# Run in Node

**Run in Node** opens a separate runner that executes the project with Node inside a WebContainer. The live runner is [https://run.yp.cybwithflourish.tech](https://run.yp.cybwithflourish.tech).

It is its own site on purpose. The runner needs cross-origin isolation, and those headers must not be set on yp., or wallet popups break.

The button is shown when the project has a `package.json`, or when it is a blank workspace. Move + React does not need it. Next.js + Sui, Astro + Sui, Vite + React + Sui, and Blank workspace do.

## What the runner does

yp. opens the runner in a new tab and hands it the files. The runner installs dependencies (npm, yarn, or pnpm, from the `packageManager` field or a lockfile) and starts `dev`, or else `start`, or else `preview`. If none of those scripts exist, it stops and you use the terminal.

The runner UI has:

- **Install**, **Start**, **Stop**, and **Restart**.
- **Output** for the install and the dev server, and **Terminal** (`jsh`) for your own commands.
- A preview of the dev server, with **Open in new tab**.
- **Send changes to yp.** copies files you changed in the terminal back into the project. `node_modules`, `.git`, `dist`, `build`, `.next`, `.astro`, and similar folders are not copied. A file over 512 KB is not copied back.

Edits you make in yp. are sent to the open runner tab. If that tab is already open, press Run in Node again only after you close it. If the browser blocks the tab, yp. says to allow pop-ups for the site.

A project with more than one `package.json` asks which folder to run.

## On a small screen, and on a phone

Under 860px the runner stacks the terminal and the preview (the terminal area is half the viewport) instead of putting them side by side. Buttons grow to 44px on a coarse pointer.

On a phone, iPad, or other mobile browser, when device memory is unreported or 4 GB or less, the runner shows a note: phones often run out of memory while installing packages, and if the tab reloads you should try a desktop browser.

If the page is not cross-origin isolated, the runner says this browser cannot run Node here. It asks for a recent desktop Chrome, Edge, Firefox, or Safari 16.4 or newer, and it says private windows and some in-app browsers block it. A failed boot tells you to use desktop Chrome, Edge, or Firefox if reload keeps failing.

Locally, run `npm run dev` inside `runner/`. That serves `http://localhost:5173`, which yp. uses in development when `NEXT_PUBLIC_RUNNER_URL` is unset. In production the URL has to be set, or yp. explains how to point it at the runner.

> On a phone: you can start Run in Node, but it is a second tab, installs can run out of memory, and the runner tells you to use a desktop browser in those cases. Use a PC for this. See [Mobile](mobile.md).
