<!-- SPDX-License-Identifier: GPL-3.0-only -->

<p align="center">
  <img src="public/yetis-playground-horizontal-white-text-3000w.png" alt="Yeti's Playground" width="640">
</p>

A browser playground for Sui Move. Write a package, build it, and deploy it to testnet or mainnet.

## Run

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

`npm install` runs `scripts/patch-sui-move-builder.mjs`. The dev server and `next build` run that same patch before they start.

## What you can do

- Start from the Hello World template, or the Tested greeting template.
- Import a local folder. If the folder has more than one `Move.toml`, you pick the package.
- Import a GitHub repo URL, or a URL that points at one folder in the repo.
- Build the open package in the browser. Compiler errors are clickable and jump to the file, line, and column.
- Connect a Sui wallet, create a burner wallet, or paste a private key, then deploy the last successful build.
- Call a deployed package, dev-inspect it, and upgrade it when an UpgradeCap is saved.
- Run `#[test]` functions in the browser. The same command locally is `sui move test`.
- Follow a tutorial from the home page. The guide sits beside the editor.
- Share a package as a link. The next browser can save a copy.
- Rename or duplicate a saved project.
- Switch the editor between testnet and mainnet. A build for one network has to be built again before you deploy it on the other.
- Drag the Files and Output edges on a wide screen. Double-click a grip to reset that panel. Sizes stay in this browser.
- The bar follows the system light or dark setting until you pin Light, Dark, or Auto.

Projects stay in this browser. Recent packages are listed on the home page. The name in the bar links back there. On a narrow bar the name shortens to `yp.`.

## Get SUI

The in-app drip is off until the server has a testnet key. Copy `.env.example` to `.env.local`:

```bash
FAUCET_PRIVATE_KEY=
FAUCET_AMOUNT_MIST=1000000000
```

`FAUCET_PRIVATE_KEY` is the key that pays the drip. Leave it empty and the request button stays hidden. `FAUCET_AMOUNT_MIST` is optional and defaults to `1000000000` (1 SUI). An address can receive one drip each 24 hours. Do not commit a real key.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Next.js dev server |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm test` | Run the Node test files under `src/lib` |
| `npm run lint` | Run ESLint |

Build compiles the package for publish. Test runs `#[test]` functions with the full Move builder. Interact reads a package from the selected network.

## License

GNU General Public License v3.0 only. See [LICENSE](LICENSE).
