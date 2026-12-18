<!-- SPDX-License-Identifier: GPL-3.0-only -->

# Import

You can import a folder from this computer, or a GitHub repository.

## A folder

**Choose folder** reads the directory the browser gives you. Paths inside `node_modules`, `target`, `build`, or `.git` are skipped, and so is any file over 500 KB in that first pass.

- One `Move.toml`: the project is that package (`Move.toml`, `Move.lock`, `Published.toml`, and `.move` files under `sources/`, `tests/`, `examples/`, and `scripts/`).
- Several `Move.toml` files: you pick which package to open.
- None: the folder opens as a workspace. Build and Deploy use a Move package if one is found later. Files the whole-repo rules skip (binaries, build folders, files over 1 MB, lockfiles over 300 KB) are left out.

## GitHub

**Connect GitHub** starts OAuth when the server has `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. The scope is `repo` and `read:user`, so you can pick public and private repositories you can see. If OAuth is not configured, the home page says so and you can still paste a public URL.

You can also paste a personal access token in the Git panel. It needs Contents read and write (fine-grained) or the `repo` scope (classic), and it stays in this browser.

**Or paste a link.** A repository URL such as `https://github.com/org/repo` works. A folder URL such as `https://github.com/org/repo/tree/branch/path` limits the scan to that folder. The host has to be `github.com`. Private repositories need a connected account. Without one, only public repos can be read, and the anonymous client is limited to 60 GitHub API calls an hour.

A tree with more than 20,000 entries is too large to scan. Paste a folder URL instead.

## Contract only or whole repo

After the scan you choose:

- **Contract only.** The Move package: manifest, sources, and tests. Not offered when there is no `Move.toml`.
- **Whole repo.** Every text file the limits allow. If several packages exist, you pick which one Build, Test, and Deploy use.

Whole repo stops at 500 files or 15 MB. The dialog says when a repo is over the limit and tells you to import the contract only or paste a folder URL. Binary files, ignored folders, files over 1 MB, and lockfiles over 300 KB are skipped and counted in the dialog.

A repo with no Move package but a Sui SDK app opens as a Sui app workspace. Anything else opens as a general workspace.

> On a phone: Connect GitHub, the repository picker, the URL field, and the import dialog all work. The home cards stack. After import, the file tree is an overlay on top of the editor, so a large repo is easier to browse on a PC. See [Mobile](mobile.md).
