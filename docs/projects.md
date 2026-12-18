<!-- SPDX-License-Identifier: GPL-3.0-only -->

# Starters

**Create a project** asks for a name and a starter. The name needs at least one letter or number and stays under 80 characters. yp. turns it into a Move package name (lowercase snake case) and, for Node apps, an npm name.

You can push the project to GitHub later from the Git tab. See [Git](git.md).

## In the browser

**Move package** is a `Move.toml` plus `sources/counter.move`: a shared counter, `increment`, `value`, and a `#[test]`. It builds and deploys in the browser. The framework dependency is `framework/testnet` until a build rewrites the rev for the network you selected.

**Move + React (lightweight)** is a Move package, a React frontend under `frontend/`, an `api/` route, and a TypeScript test. **Preview** runs the frontend in the browser. No Node process is required. **Test** runs the Move tests and, on testnet, the TS test.

## In the Node runner

These four set a workspace and show **Run in Node**. Each framework starter also includes a `move/` package (the same counter) so Build and Deploy still have a contract.

| Starter | What you get |
| --- | --- |
| Next.js + Sui | Next.js App Router, dApp Kit wallet connect, `move/` contract. |
| Astro + Sui | An Astro site that reads Sui testnet with `@mysten/sui`, plus `move/`. |
| Vite + React + Sui | Vite, React, dApp Kit, plus `move/`. |
| Blank workspace | A `package.json` and a README. The runner terminal can scaffold Next, Astro, or Vite. |

dApp Kit starters target `@mysten/dapp-kit-react` and `@mysten/sui`, with testnet as the default network and mainnet available. The badge on each card says **Runs in browser** or **Node runner**.

## Quick start

Quick start is separate from Create a project. It opens Blank project, Hello World, Tested greeting, or Full-stack dApp without the name dialog. Full-stack dApp is the in-browser frontend, not the Node runner.

> On a phone: the new-project dialog and the home cards work. They stack in one column. Running a Node starter is a second tab and is a better fit for a PC. See [Run in Node](run-in-node.md) and [Mobile](mobile.md).
