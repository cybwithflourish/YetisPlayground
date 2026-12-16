// SPDX-License-Identifier: GPL-3.0-only

/** Move package + React frontend + in-browser API route + TS tests, all run in the browser. */
export const fullStackTemplate = {
  name: "Full-stack dApp",
  files: {
    "Move.toml": `[package]
name = "counter_app"
version = "0.0.1"
edition = "2024"

[addresses]
counter_app = "0x0"

[dependencies]
Sui = { git = "https://github.com/MystenLabs/sui.git", subdir = "crates/sui-framework/packages/sui-framework", rev = "framework/testnet" }`,
    "sources/counter.move": `module counter_app::counter {
    /// One shared counter anyone can bump.
    public struct Counter has key {
        id: UID,
        value: u64,
    }

    /// Publishing shares the first Counter. The preview finds it as env.objects.Counter.
    fun init(ctx: &mut TxContext) {
        transfer::share_object(Counter { id: object::new(ctx), value: 0 });
    }

    public fun create(ctx: &mut TxContext) {
        transfer::share_object(Counter { id: object::new(ctx), value: 0 });
    }

    public fun increment(counter: &mut Counter) {
        counter.value = counter.value + 1;
    }

    public fun value(counter: &Counter): u64 {
        counter.value
    }

    #[test]
    fun increment_adds_one() {
        let mut ctx = tx_context::dummy();
        let mut counter = Counter { id: object::new(&mut ctx), value: 0 };
        increment(&mut counter);
        assert!(value(&counter) == 1, 0);
        let Counter { id, value: _ } = counter;
        id.delete();
    }
}`,
    "frontend/index.html": `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Counter dApp</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./main.tsx"><\/script>
  </body>
</html>`,
    "frontend/main.tsx": `import { createRoot } from 'react-dom/client';
import { DAppKitProvider } from '@mysten/dapp-kit-react';
import App from './App';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <DAppKitProvider>
    <App />
  </DAppKitProvider>,
);`,
    "frontend/App.tsx": `import { useCallback, useEffect, useState } from 'react';
import { Transaction } from '@mysten/sui/transactions';
import { useCurrentAccount, useDAppKit } from '@mysten/dapp-kit-react';
import { env } from '@yp/env';
// Written after each deploy from the package ABI, with the package id filled in.
import * as counter from '../generated/counter';

function short(id: string) {
  return id.slice(0, 6) + '...' + id.slice(-4);
}

export default function App() {
  const account = useCurrentAccount();
  const dAppKit = useDAppKit();
  const counterId = env.objects.Counter;
  const [value, setValue] = useState<number | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  // api/counter.ts answers this in a worker in your browser.
  // Retries a few times: a fresh deploy can take a moment to reach the RPC node.
  const refresh = useCallback(async () => {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const response = await fetch('/api/counter');
        const data = await response.json();
        if (response.status === 404) {
          setStatus(data.error ?? 'Could not read the counter.');
          return;
        }
        if (response.ok) {
          console.log('GET /api/counter ->', JSON.stringify(data));
          setValue(data.value);
          return;
        }
      } catch {
        // Try again below.
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    setStatus('Could not read the counter. Press Reload to try again.');
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const increment = async () => {
    if (!counterId) return;
    setBusy(true);
    setStatus('Waiting for approval...');
    try {
      const tx = new Transaction();
      counter.increment(tx, { counter: counterId });
      const result = await dAppKit.signAndExecuteTransaction({ transaction: tx });
      setStatus('Incremented in ' + result.digest.slice(0, 10) + '...');
      await refresh();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="card">
      <p className="eyebrow">Shared Counter on {env.network}</p>
      <p className="value" data-testid="counter-value">{value ?? '-'}</p>
      <button type="button" onClick={increment} disabled={busy || !account || !counterId}>
        {busy ? 'Incrementing...' : 'Increment'}
      </button>
      <p className="meta">{account ? 'Signer ' + short(account.address) : 'Create a burner or connect a wallet in the playground.'}</p>
      <p className="meta">{counterId ? 'Counter ' + short(counterId) : 'Deploy the package to create the Counter.'}</p>
      {status && <p className="status" data-testid="status">{status}</p>}
    </main>
  );
}`,
    "frontend/styles.css": `:root { color-scheme: dark; font-family: system-ui, sans-serif; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #101014; color: #f4f4f5; }
.card { width: min(320px, 90vw); padding: 24px; border-radius: 20px; background: #1b1b21; border: 1px solid #ffffff1a; text-align: center; }
.eyebrow { margin: 0; font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: #93c5fd; }
.value { margin: 12px 0 16px; font-size: 56px; font-weight: 700; }
button { height: 40px; padding: 0 20px; border: 0; border-radius: 999px; background: #4da2ff; color: #0b1220; font-weight: 600; cursor: pointer; }
button:disabled { opacity: 0.5; cursor: not-allowed; }
.meta { margin: 10px 0 0; font-size: 12px; color: #a1a1aa; }
.status { margin: 12px 0 0; font-size: 12px; color: #fde68a; word-break: break-word; }`,
    "api/counter.ts": `import { SuiGrpcClient } from '@mysten/sui/grpc';
import { env } from '@yp/env';

// Runs in a worker in your browser. The preview reaches it with fetch('/api/counter').
export async function GET(request: Request): Promise<Response> {
  const id = new URL(request.url).searchParams.get('id') ?? env.objects.Counter;
  if (!id) {
    return Response.json({ error: 'Deploy the package first to create the Counter.' }, { status: 404 });
  }
  const client = new SuiGrpcClient({ network: env.network, baseUrl: env.rpcUrl });
  const { object } = await client.getObject({ objectId: id, include: { json: true } });
  const fields = (object.json ?? {}) as { value?: string | number };
  return Response.json({ id, value: Number(fields.value ?? 0), version: object.version, network: env.network });
}`,
    "tests/counter.test.ts": `import { test, expect } from '@yp/test';
import { Transaction } from '@mysten/sui/transactions';
import * as counter from '../generated/counter';

// Runs in a worker against the package you deployed. Signing uses the playground's active signer.
async function readValue(client: any, id: string): Promise<number> {
  const { object } = await client.getObject({ objectId: id, include: { json: true } });
  return Number(object.json.value);
}

test('the deployed package created a Counter', ({ packageId, objects }) => {
  expect(packageId).toBeTruthy();
  expect(objects.Counter).toBeDefined();
});

test('bindings point at the latest package', ({ packageId }) => {
  expect(counter.PACKAGE_ID).toBe(packageId);
});

test('increment adds one', async ({ client, objects, signAndExecute }) => {
  const before = await readValue(client, objects.Counter);
  const tx = new Transaction();
  counter.increment(tx, { counter: objects.Counter });
  await signAndExecute(tx);
  const after = await readValue(client, objects.Counter);
  expect(after).toBe(before + 1);
});`,
  },
};
