<!-- SPDX-License-Identifier: GPL-3.0-only -->

<p align="center">
  <img src="public/yetis-playground-horizontal-white-text-3000w.png" alt="Yeti's Playground" width="640">
</p>

A browser playground for the Sui stack. Write a Move package, build and test it, deploy to testnet or mainnet, and call what you published. Full-stack starters can run in a separate Node runner.

Live site: [https://yp.cybwithflourish.tech](https://yp.cybwithflourish.tech)

Node runner: [https://run.yp.cybwithflourish.tech](https://run.yp.cybwithflourish.tech)

## Docs

Documentation lives in [docs/](docs/README.md). The site serves those files at [https://yp.cybwithflourish.tech/docs](https://yp.cybwithflourish.tech/docs).

## Run

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

`npm install` runs `scripts/patch-sui-move-builder.mjs`. The dev server and `next build` run that same patch before they start.

For Run in Node locally, `npm run dev` inside `runner/` serves `http://localhost:5173`, which yp. uses in development.

## Local development with Docker

Postgres and Valkey enforce the drip when `DATABASE_URL` is set. With that variable empty, `npm run dev` keeps the JSON claim file and does not need either service.

Start the databases, then run the app on the host:

```bash
docker compose up -d postgres valkey
```

Copy `.env.example` to `.env.local` and point the app at the published ports:

```bash
DATABASE_URL=postgres://faucet:faucet@127.0.0.1:5432/faucet
VALKEY_URL=redis://127.0.0.1:6379
```

Apply the schema and start the dev server:

```bash
npm run db:migrate
npm run dev
```

Postgres listens on port 5432 and Valkey on port 6379. Claims live in `faucet_claims`. Each attempt is written to `faucet_requests`.

Run the whole stack from source, including the production build:

```bash
docker compose up --build
```

The app listens on port 3000. The image build skips migrations because `DATABASE_URL` is unset there. On startup the container applies them when Compose sets `DATABASE_URL`, then serves the production build. Compose reads `FAUCET_PRIVATE_KEY` from the shell or from a `.env` file in this directory. The database password in `docker-compose.yml` is for that local file only.

## What you can do

- Create a project: Move package, Move + React (lightweight), Next.js + Sui, Astro + Sui, Vite + React + Sui, or a blank workspace. Move and Move + React run in the browser. The others open in Run in Node.
- Quick start still opens a smaller template: Blank project, Hello World, Tested greeting, or Full-stack dApp (the in-browser preview).
- Import a local folder. Several `Move.toml` files ask which package to open. None opens the folder as a workspace.
- Import from GitHub by connecting the account and picking a repository, or by pasting a repo or folder URL. Then choose the contract only, or the whole repo. Private repos need a connected account.
- Use the Git panel: branch, changes, diff, commit and push, pull, or publish a new repository.
- Build the open package in the browser. Compiler errors are clickable and jump to the file, line, and column. A build for one network has to be built again before you deploy it on the other.
- Run `#[test]` functions in the browser. The same command locally is `sui move test`. On a non-workspace project, Test also runs TypeScript tests, and those only sign on testnet.
- Connect a Sui wallet, create a burner wallet, or paste a private key, then deploy the last successful build. Mainnet asks you to click Deploy again.
- Call a deployed package, dev-inspect it, and upgrade it when an UpgradeCap is saved.
- Get testnet SUI from the in-app drip when the server has a faucet key, or from the Sui faucet. Mainnet has no faucet. The panel links to Payfrica.
- Follow a guide from the home page. The lesson stays in the editor. [docs/guides.md](docs/guides.md) lists them and explains the panel.
- Share a package as a link when it has a root `Move.toml`. The next browser can open a copy. Larger projects, and starters that keep the contract in `move/`, should use Git or a zip.
- Run in Node for Next.js, Astro, Vite, and blank workspaces, on [https://run.yp.cybwithflourish.tech](https://run.yp.cybwithflourish.tech).
- Preview the in-browser frontend for Move + React.
- Rename, duplicate, or remove a saved project. Projects stay in this browser. Recent packages are listed on the home page.
- Drag the Files and Output edges from 768px up. Double-click a grip to reset that panel. Sizes stay in this browser.
- The bar follows the system light or dark setting until you pin Light, Dark, or Auto.
- On a narrow bar the wordmark shortens to the yeti icon. Under 768px, most actions sit in the menu. Build and Deploy stay on the bar. See [docs/mobile.md](docs/mobile.md) for what is comfortable on a phone and what should be a PC.

## Get SUI

The in-app drip is off until the server has a testnet key. Copy `.env.example` to `.env.local`:

```bash
FAUCET_PRIVATE_KEY=
FAUCET_AMOUNT_MIST=2000000000
FAUCET_MIN_RESERVE_MIST=5000000000
```

`FAUCET_PRIVATE_KEY` is the key that pays the drip. Leave it empty and the request button stays hidden. `FAUCET_AMOUNT_MIST` is optional and defaults to `2000000000` (2 SUI). `FAUCET_MIN_RESERVE_MIST` defaults to `5000000000` (5 SUI). An address can receive one drip each 24 hours. With Postgres configured, the server also caps the faucet at `FAUCET_DAILY_CAP_SUI` (default 100 SUI) over a rolling 24 hours, and Valkey limits each IP to `FAUCET_IP_LIMIT_PER_HOUR` requests (default 3). Do not commit a real key.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Next.js dev server |
| `npm run build` | Production build. Applies `db/migrations` when `DATABASE_URL` is set, including on Vercel, and skips them when it is empty. |
| `npm start` | Serve the production build |
| `npm test` | Run the Node test files under `src/lib` |
| `npm run lint` | Run ESLint |
| `npm run db:migrate` | Apply SQL files in `db/migrations`. Fails when `DATABASE_URL` is unset. |

Build compiles the package for publish. Test runs `#[test]` functions with the full Move builder. Interact reads a package from the selected network.

## License

GNU General Public License v3.0 only. See [LICENSE](LICENSE).
