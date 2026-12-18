<!-- SPDX-License-Identifier: GPL-3.0-only -->

# Getting started

Open [https://yp.cybwithflourish.tech](https://yp.cybwithflourish.tech). Nothing is installed for a Move package: build, test, and deploy run in the browser.

## Create a project

On the home page, choose **Create a project**. Name it, then pick a starter. The Move package name is derived for you.

| Starter | Where it runs |
| --- | --- |
| Move package | Browser. Build, test, and deploy here. |
| Move + React (lightweight) | Browser, including a sandboxed Preview. No Node. |
| Next.js + Sui | [Run in Node](run-in-node.md) |
| Astro + Sui | [Run in Node](run-in-node.md) |
| Vite + React + Sui | [Run in Node](run-in-node.md) |
| Blank workspace | [Run in Node](run-in-node.md). The terminal can run create-next-app, create-astro, or create-vite. |

**Quick start** opens a smaller template: Blank project, Hello World, Tested greeting, or Full-stack dApp. Full-stack dApp is the in-browser preview, the same idea as Move + React.

## Or bring code in

- **Import a folder.** Several `Move.toml` files ask which package to open. None opens the folder as a workspace.
- **Import from GitHub.** Connect GitHub and pick a repository, or paste a repo or folder URL. Then choose contract only or the whole repo. See [Import](import.md).

## First loop

1. Open `sources/` and read the module.
2. Press **Build**. Compiler errors in Output are links to the file, line, and column.
3. Press **Test** if the package has `#[test]` functions.
4. Switch the network to testnet, connect a wallet or create a burner, and [get testnet SUI](get-sui.md).
5. Press **Deploy**, then **Interact**.

Saved projects are listed under Recent. Rename, duplicate, or remove them there. Remove deletes the copy in this browser. The repository stays where it is.

> On a phone: creating a project, importing, building, and deploying all work. The files list covers the editor, and you only get one code pane. Use a PC when you want the guide or preview beside the code. Details are on [Mobile](mobile.md).
