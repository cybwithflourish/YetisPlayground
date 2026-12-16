// SPDX-License-Identifier: GPL-3.0-only

/** Module worker that runs tests/*.test.ts. Signing goes back to the page, which holds the key. */

import { SuiGrpcClient } from '@mysten/sui/grpc';
import { Transaction } from '@mysten/sui/transactions';
import { takeTests, type TestContext } from './yp-test';

interface RunMessage {
  type: 'run';
  files: { file: string; url: string }[];
  env: { network: 'testnet' | 'mainnet'; packageId: string | null; objects: Record<string, string>; address: string | null; rpcUrl: string };
}

const scope = self as unknown as { postMessage: (value: unknown) => void; addEventListener: (type: 'message', fn: (event: MessageEvent) => void) => void };
const pending = new Map<number, { resolve: (value: { digest: string }) => void; reject: (error: Error) => void }>();
let seq = 0;

function text(value: unknown): string {
  if (typeof value === 'string') return value;
  try { return JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)); } catch { return String(value); }
}

scope.addEventListener('message', (event) => {
  const data = event.data as { type?: string; id?: number; ok?: boolean; digest?: string; error?: string };
  if (data.type === 'sign-result' && typeof data.id === 'number') {
    const waiter = pending.get(data.id);
    pending.delete(data.id);
    if (!waiter) return;
    if (data.ok && data.digest) waiter.resolve({ digest: data.digest });
    else waiter.reject(new Error(data.error || 'The transaction was not signed.'));
    return;
  }
  if (data.type === 'run') void run(event.data as RunMessage);
});

async function run(message: RunMessage) {
  const client = new SuiGrpcClient({ network: message.env.network, baseUrl: message.env.rpcUrl });
  const results: { file: string; name: string; ok: boolean; ms: number; error?: string }[] = [];
  const ctx: TestContext = {
    ...message.env,
    client,
    async signAndExecute(transaction: unknown) {
      const tx = transaction instanceof Transaction ? transaction : Transaction.from(transaction as string);
      if (message.env.address) tx.setSenderIfNotSet(message.env.address);
      const json = await tx.toJSON();
      const id = ++seq;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        scope.postMessage({ type: 'sign', id, tx: json });
      });
    },
    log: (...values: unknown[]) => scope.postMessage({ type: 'log', text: values.map(text).join(' ') }),
  };
  for (const item of message.files) {
    try {
      takeTests();
      await import(/* webpackIgnore: true */ item.url);
    } catch (error) {
      results.push({ file: item.file, name: '(load file)', ok: false, ms: 0, error: error instanceof Error ? error.message : String(error) });
      continue;
    }
    const tests = takeTests();
    if (tests.length === 0) results.push({ file: item.file, name: '(no tests registered)', ok: false, ms: 0, error: 'Call test(name, fn) from @yp/test.' });
    for (const entry of tests) {
      if (entry.skip) continue;
      const start = performance.now();
      try {
        await entry.fn(ctx);
        results.push({ file: item.file, name: entry.name, ok: true, ms: performance.now() - start });
      } catch (error) {
        results.push({ file: item.file, name: entry.name, ok: false, ms: performance.now() - start, error: error instanceof Error ? error.message : String(error) });
      }
    }
  }
  scope.postMessage({ type: 'done', results });
}
