// SPDX-License-Identifier: GPL-3.0-only

import { fullStackTemplate } from './templates-fullstack';
import type { FileMap, RepoKind } from './types';

/** browser: runs in yp. right away. node: runs in the separate WebContainer runner (Run in Node). */
export type StarterRuntime = 'browser' | 'node';

export interface StarterProject {
  files: FileMap;
  /** Set for Node starters, so yp. treats them as workspaces. */
  workspace?: RepoKind;
  /** Folder of the Move package inside a workspace. */
  movePackageDir?: string;
}

export interface Starter {
  id: 'move' | 'move-react' | 'nextjs-sui' | 'astro-sui' | 'vite-react-sui' | 'blank';
  name: string;
  description: string;
  runtime: StarterRuntime;
  /** Short stack summary shown under the name. */
  stack: string;
  create(projectName: string): StarterProject;
}

export const SUI_VERSION = '^3.1.2';
export const DAPP_KIT_VERSION = '^3.0.5';

const SUI_DEP = 'Sui = { git = "https://github.com/MystenLabs/sui.git", subdir = "crates/sui-framework/packages/sui-framework", rev = "framework/testnet" }';

/** A Move package and address name: lowercase snake case that starts with a letter. */
export function moveName(projectName: string): string {
  const snake = projectName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!snake) return 'my_app';
  const named = /^[a-z]/.test(snake) ? snake : 'app_' + snake;
  return named.slice(0, 48).replace(/_+$/g, '');
}

/** An npm package name: lowercase kebab case. */
export function npmName(projectName: string): string {
  const kebab = projectName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return kebab || 'my-app';
}

/** Validation for the name field. Null when the name is fine. */
export function projectNameError(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Give the project a name.';
  if (trimmed.length > 80) return 'Use a name under 80 characters.';
  if (!/[a-z0-9]/i.test(trimmed)) return 'Use at least one letter or number.';
  return null;
}

/** Text safe to drop into JSX, HTML or a quoted string in starter files. */
function plain(text: string): string {
  return text.replace(/[<>{}'"`\\&]/g, '').trim() || 'My app';
}

export function moveToml(name: string): string {
  return ['[package]', 'name = "' + name + '"', 'version = "0.0.1"', 'edition = "2024"', '', '[addresses]', name + ' = "0x0"', '', '[dependencies]', SUI_DEP, ''].join('\n');
}

function counterModule(name: string): string {
  return [
    'module ' + name + '::counter {',
    '    /// One shared counter anyone can bump.',
    '    public struct Counter has key {',
    '        id: UID,',
    '        value: u64,',
    '    }',
    '',
    '    fun init(ctx: &mut TxContext) {',
    '        transfer::share_object(Counter { id: object::new(ctx), value: 0 });',
    '    }',
    '',
    '    public fun increment(counter: &mut Counter) {',
    '        counter.value = counter.value + 1;',
    '    }',
    '',
    '    public fun value(counter: &Counter): u64 {',
    '        counter.value',
    '    }',
    '',
    '    #[test]',
    '    fun test_increment() {',
    '        let mut ctx = tx_context::dummy();',
    '        let mut counter = Counter { id: object::new(&mut ctx), value: 0 };',
    '        increment(&mut counter);',
    '        assert!(value(&counter) == 1);',
    '        let Counter { id, value: _ } = counter;',
    '        id.delete();',
    '    }',
    '}',
    '',
  ].join('\n');
}

/** The optional Move package every framework starter carries in move/. */
function moveFolder(name: string): FileMap {
  return {
    'move/Move.toml': moveToml(name),
    'move/sources/counter.move': counterModule(name),
  };
}

function json(value: unknown): string {
  return JSON.stringify(value, null, 2) + '\n';
}

const GITIGNORE = ['node_modules', '.next', 'dist', '.astro', 'move/build', '.env*.local', ''].join('\n');

const DAPP_KIT_TS = `import { createDAppKit } from '@mysten/dapp-kit-react';
import { SuiGrpcClient } from '@mysten/sui/grpc';

const GRPC_URLS = {
  testnet: 'https://fullnode.testnet.sui.io:443',
  mainnet: 'https://fullnode.mainnet.sui.io:443',
} as const;

export const dAppKit = createDAppKit({
  networks: ['testnet', 'mainnet'],
  defaultNetwork: 'testnet',
  createClient(network) {
    return new SuiGrpcClient({ network, baseUrl: GRPC_URLS[network] });
  },
});

declare module '@mysten/dapp-kit-react' {
  interface Register {
    dAppKit: typeof dAppKit;
  }
}
`;

/** Wallet button plus the connected account's testnet balance. Shared by the React starters. */
const WALLET_PANEL_TSX = `import { useEffect, useState } from 'react';
import { useCurrentAccount, useDAppKit } from '@mysten/dapp-kit-react';
import { ConnectButton } from '@mysten/dapp-kit-react/ui';

export function WalletPanel() {
  const dAppKit = useDAppKit();
  const account = useCurrentAccount();
  const [balance, setBalance] = useState<string | null>(null);

  useEffect(() => {
    if (!account) return;
    let live = true;
    dAppKit
      .getClient('testnet')
      .getBalance({ owner: account.address })
      .then((response) => {
        if (live) setBalance(response.balance?.balance ?? '0');
      })
      .catch(() => {
        if (live) setBalance(null);
      });
    return () => {
      live = false;
    };
  }, [account, dAppKit]);

  return (
    <section className="card">
      <ConnectButton />
      {account ? (
        <p>
          <code>{account.address.slice(0, 6)}…{account.address.slice(-4)}</code>
          {balance !== null && <> · {(Number(balance) / 1e9).toFixed(3)} SUI on testnet</>}
        </p>
      ) : (
        <p className="muted">Connect a wallet to read your testnet balance.</p>
      )}
    </section>
  );
}
`;

const BASE_CSS = `:root {
  color-scheme: light dark;
  font-family: Inter, ui-sans-serif, system-ui, sans-serif;
  color: #333;
  background: #fafafa;
}
body { margin: 0; }
main { max-width: 680px; margin: 0 auto; padding: 48px 16px; }
h1 { font-size: 32px; font-weight: 500; letter-spacing: -0.025em; margin: 0 0 8px; color: #111; }
.muted { color: #6b6b6b; }
.card { margin-top: 24px; padding: 20px; border: 1px solid #ebebeb; border-radius: 12px; background: #fff; }
code { font-family: ui-monospace, Menlo, monospace; font-size: 13px; }
@media (prefers-color-scheme: dark) {
  :root { color: #d8d8d4; background: #101012; }
  h1 { color: #f4f4f2; }
  .card { background: #16161a; border-color: rgb(255 255 255 / 0.1); }
  .muted { color: #9c9c96; }
}
`;

const RUN_NOTE = 'Run it with **Run in Node** in yp., or locally with `npm install && npm run dev`.';

function readme(title: string): string {
  return '# ' + title + '\n\n' + RUN_NOTE + '\n\nThe Move package lives in `move/`. Build, test and deploy it from yp.\n';
}

export const starters: Starter[] = [
  {
    id: 'move',
    name: 'Move package',
    description: 'A pure Move contract with a test. Compiles and deploys in the browser.',
    runtime: 'browser',
    stack: 'Move',
    create(projectName) {
      const name = moveName(projectName);
      return { files: { 'Move.toml': moveToml(name), 'sources/counter.move': counterModule(name) } };
    },
  },
  {
    id: 'move-react',
    name: 'Move + React (lightweight)',
    description: 'Move package, React frontend, API route and TS tests in the built-in preview. No Node needed.',
    runtime: 'browser',
    stack: 'Move · React preview',
    create(projectName) {
      const name = moveName(projectName);
      const files: FileMap = { ...fullStackTemplate.files };
      const original = /name = "([a-z_0-9]+)"/.exec(files['Move.toml'] ?? '')?.[1];
      if (original) {
        for (const [path, text] of Object.entries(files)) {
          if (path.endsWith('.move') || path === 'Move.toml') files[path] = text.split(original + '::').join(name + '::').replace(new RegExp('\\b' + original + '\\b', 'g'), name);
        }
      }
      return { files };
    },
  },
  {
    id: 'nextjs-sui',
    name: 'Next.js + Sui',
    description: 'Next.js App Router with dApp Kit wallet connect and a move/ contract.',
    runtime: 'node',
    stack: 'Next.js · @mysten/sui · dApp Kit · Move',
    create(projectName) {
      const name = moveName(projectName);
      const title = plain(projectName);
      return {
        workspace: 'fullstack-sui',
        movePackageDir: 'move',
        files: {
          'package.json': json({
            name: npmName(projectName),
            private: true,
            version: '0.1.0',
            scripts: { dev: 'next dev', build: 'next build', start: 'next start' },
            dependencies: {
              '@mysten/dapp-kit-react': DAPP_KIT_VERSION,
              '@mysten/sui': SUI_VERSION,
              next: '^15.5.0',
              react: '^19.1.0',
              'react-dom': '^19.1.0',
            },
            devDependencies: { '@types/node': '^22.0.0', '@types/react': '^19.1.0', '@types/react-dom': '^19.1.0', typescript: '^5.9.0' },
          }),
          'next.config.mjs': "/** @type {import('next').NextConfig} */\nconst nextConfig = {};\n\nexport default nextConfig;\n",
          'tsconfig.json': json({
            compilerOptions: {
              target: 'ES2020', lib: ['dom', 'dom.iterable', 'esnext'], allowJs: false, skipLibCheck: true, strict: true, noEmit: true,
              esModuleInterop: true, module: 'esnext', moduleResolution: 'bundler', resolveJsonModule: true, isolatedModules: true,
              jsx: 'preserve', incremental: true, plugins: [{ name: 'next' }], paths: { '@/*': ['./*'] },
            },
            include: ['next-env.d.ts', '**/*.ts', '**/*.tsx'],
            exclude: ['node_modules', 'move'],
          }),
          'app/layout.tsx': `import type { ReactNode } from 'react';
import { Providers } from './providers';
import './globals.css';

export const metadata = { title: '` + title + `' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
`,
          'app/providers.tsx': `'use client';

import type { ReactNode } from 'react';
import { DAppKitProvider } from '@mysten/dapp-kit-react';
import { dAppKit } from '@/lib/dapp-kit';

export function Providers({ children }: { children: ReactNode }) {
  return <DAppKitProvider dAppKit={dAppKit}>{children}</DAppKitProvider>;
}
`,
          'app/page.tsx': `'use client';

import { WalletPanel } from '@/components/wallet-panel';

export default function Home() {
  return (
    <main>
      <h1>` + title + `</h1>
      <p className="muted">Next.js and Sui. Edit app/page.tsx, or the contract in move/.</p>
      <WalletPanel />
    </main>
  );
}
`,
          'app/globals.css': BASE_CSS,
          'components/wallet-panel.tsx': "'use client';\n\n" + WALLET_PANEL_TSX,
          'lib/dapp-kit.ts': DAPP_KIT_TS,
          '.gitignore': GITIGNORE,
          'README.md': readme(title),
          ...moveFolder(name),
        },
      };
    },
  },
  {
    id: 'astro-sui',
    name: 'Astro + Sui',
    description: 'An Astro site that reads Sui testnet with @mysten/sui, plus a move/ contract.',
    runtime: 'node',
    stack: 'Astro · @mysten/sui · Move',
    create(projectName) {
      const name = moveName(projectName);
      const title = plain(projectName);
      return {
        workspace: 'fullstack-sui',
        movePackageDir: 'move',
        files: {
          'package.json': json({
            name: npmName(projectName),
            private: true,
            version: '0.1.0',
            type: 'module',
            scripts: { dev: 'astro dev', build: 'astro build', preview: 'astro preview' },
            dependencies: { '@mysten/sui': SUI_VERSION, astro: '^5.13.0' },
          }),
          'astro.config.mjs': "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({});\n",
          'tsconfig.json': json({ extends: 'astro/tsconfigs/strict', include: ['.astro/types.d.ts', '**/*'], exclude: ['dist', 'move'] }),
          'src/lib/sui.ts': `import { SuiGrpcClient } from '@mysten/sui/grpc';

export const client = new SuiGrpcClient({ network: 'testnet', baseUrl: 'https://fullnode.testnet.sui.io:443' });

/** SUI balance of an address on testnet, in SUI. */
export async function balanceOf(owner: string): Promise<number> {
  const response = await client.getBalance({ owner });
  return Number(response.balance?.balance ?? '0') / 1e9;
}
`,
          'src/pages/index.astro': `---
import '../styles/global.css';
const title = '` + title + `';
---
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{title}</title>
  </head>
  <body>
    <main>
      <h1>{title}</h1>
      <p class="muted">Astro and Sui. Edit src/pages/index.astro, or the contract in move/.</p>
      <form class="card" id="lookup">
        <label for="address">Sui address</label>
        <input id="address" name="address" placeholder="0x…" autocomplete="off" />
        <button type="submit">Check testnet balance</button>
        <p id="result" class="muted" role="status"></p>
      </form>
    </main>
    <script>
      import { balanceOf } from '../lib/sui';
      const form = document.getElementById('lookup') as HTMLFormElement;
      const result = document.getElementById('result') as HTMLParagraphElement;
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const address = String(new FormData(form).get('address') ?? '').trim();
        result.textContent = 'Reading testnet…';
        try {
          result.textContent = (await balanceOf(address)).toFixed(3) + ' SUI';
        } catch {
          result.textContent = 'Unable to read that address. Check it starts with 0x, then try again.';
        }
      });
    <\/script>
  </body>
</html>
`,
          'src/styles/global.css': BASE_CSS + 'label { display: block; font-size: 13px; font-weight: 500; margin-bottom: 8px; }\ninput { width: 100%; box-sizing: border-box; height: 40px; padding: 0 12px; border: 1px solid #8a8a8a; border-radius: 8px; font: inherit; }\nbutton { margin-top: 12px; height: 40px; padding: 0 16px; border: 0; border-radius: 10px; background: #0070e0; color: #fff; font: inherit; font-weight: 500; }\n',
          '.gitignore': GITIGNORE,
          'README.md': readme(title),
          ...moveFolder(name),
        },
      };
    },
  },
  {
    id: 'vite-react-sui',
    name: 'Vite + React + Sui',
    description: 'A Vite React app with dApp Kit wallet connect, plus a move/ contract.',
    runtime: 'node',
    stack: 'Vite · React · @mysten/sui · dApp Kit · Move',
    create(projectName) {
      const name = moveName(projectName);
      const title = plain(projectName);
      return {
        workspace: 'fullstack-sui',
        movePackageDir: 'move',
        files: {
          'package.json': json({
            name: npmName(projectName),
            private: true,
            version: '0.1.0',
            type: 'module',
            scripts: { dev: 'vite', build: 'tsc -b && vite build', preview: 'vite preview' },
            dependencies: {
              '@mysten/dapp-kit-react': DAPP_KIT_VERSION,
              '@mysten/sui': SUI_VERSION,
              react: '^19.1.0',
              'react-dom': '^19.1.0',
            },
            devDependencies: {
              '@types/react': '^19.1.0',
              '@types/react-dom': '^19.1.0',
              '@vitejs/plugin-react': '^5.0.0',
              typescript: '^5.9.0',
              vite: '^7.1.0',
            },
          }),
          'vite.config.ts': "import { defineConfig } from 'vite';\nimport react from '@vitejs/plugin-react';\n\nexport default defineConfig({ plugins: [react()] });\n",
          'tsconfig.json': json({
            compilerOptions: { target: 'ES2022', lib: ['ES2022', 'DOM', 'DOM.Iterable'], module: 'ESNext', moduleResolution: 'bundler', jsx: 'react-jsx', strict: true, noEmit: true, skipLibCheck: true, isolatedModules: true },
            include: ['src'],
          }),
          'index.html': '<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n    <title>' + title + '</title>\n  </head>\n  <body>\n    <div id="root"></div>\n    <script type="module" src="/src/main.tsx"><\/script>\n  </body>\n</html>\n',
          'src/main.tsx': `import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DAppKitProvider } from '@mysten/dapp-kit-react';
import { dAppKit } from './dapp-kit';
import { App } from './App';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DAppKitProvider dAppKit={dAppKit}>
      <App />
    </DAppKitProvider>
  </StrictMode>,
);
`,
          'src/App.tsx': `import { WalletPanel } from './WalletPanel';

export function App() {
  return (
    <main>
      <h1>` + title + `</h1>
      <p className="muted">Vite, React and Sui. Edit src/App.tsx, or the contract in move/.</p>
      <WalletPanel />
    </main>
  );
}
`,
          'src/WalletPanel.tsx': WALLET_PANEL_TSX,
          'src/dapp-kit.ts': DAPP_KIT_TS,
          'src/index.css': BASE_CSS,
          '.gitignore': GITIGNORE,
          'README.md': readme(title),
          ...moveFolder(name),
        },
      };
    },
  },
  {
    id: 'blank',
    name: 'Blank workspace',
    description: 'Start from zero, or run create-next-app, create-astro or create-vite in the Node terminal.',
    runtime: 'node',
    stack: 'Empty · Node terminal',
    create(projectName) {
      const title = plain(projectName);
      return {
        workspace: 'general',
        files: {
          'package.json': json({ name: npmName(projectName), private: true, version: '0.1.0', scripts: {} }),
          'README.md': '# ' + title + '\n\nAn empty workspace. Open **Run in Node** and use the terminal, for example:\n\n```sh\nnpx create-vite@latest app -- --template react-ts\nnpx create-next-app@latest app\nnpm create astro@latest app\n```\n',
        },
      };
    },
  },
];

export function starterById(id: string): Starter | undefined {
  return starters.find((starter) => starter.id === id);
}
