<!-- SPDX-License-Identifier: GPL-3.0-only -->

# Build and test

**Build** compiles the open Move package in the browser for the network selected in the bar (testnet or mainnet). The framework rev is set to `framework/testnet` or `framework/mainnet` for that build. A dependency written as an MVR name (`r.mvr`) is resolved for the same network, and Output says what it resolved to.

Output lists the modules when the build succeeds. Errors and warnings name a file, line, and column. Click the line to open that spot.

A build belongs to one network. Deploying on the other network asks you to build again.

If the project is a workspace, Build uses the Move package that was chosen at import (often a `move/` folder). With no Move package, Build and Deploy are hidden and the bar shows Git instead.

## Test

**Test** runs `#[test]` functions in the browser. The same command on your machine is `sui move test`. Output marks each test PASS or FAIL.

On a project that is not a workspace (a Move package, or Move + React), Test also runs TypeScript files under `tests/` that end in `.test.ts`, `.test.tsx`, or `.test.js`. Those TS tests only sign on testnet. A workspace, including the Node starters and a whole-repo import, does not run those TS files from the Test button.

## Preview

Move + React, and the Full-stack dApp quick start, include a `frontend/` app. **Preview** runs that frontend in a sandboxed frame, with an API route from `api/` when one is present. Edits to the frontend reload the preview. Move edits do not. The preview can ask your signer to approve a transaction.

Node starters do not use this preview. They use [Run in Node](run-in-node.md).

> On a phone: Build and Test are available. Build stays on the bar. Test is inside the menu. Output opens and closes, but you cannot drag it taller under 768px. See [Mobile](mobile.md).
