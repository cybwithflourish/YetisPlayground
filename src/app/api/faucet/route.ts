// SPDX-License-Identifier: GPL-3.0-only

import { SuiGrpcClient } from '@mysten/sui/grpc';
import { Transaction } from '@mysten/sui/transactions';
import { isValidSuiAddress, normalizeSuiAddress } from '@mysten/sui/utils';
import { readDeployOutcome } from '@/lib/deploy';
import { claimDecision, faucetReserveOk, parseFaucetAmount } from '@/lib/faucet';
import { updateClaims } from '@/lib/faucet-store';
import { keypairFromSecret } from '@/lib/signer';

export const runtime = 'nodejs';

const TESTNET_URL = 'https://fullnode.testnet.sui.io:443';

function faucetEnabled(): boolean {
  return Boolean(process.env.FAUCET_PRIVATE_KEY?.trim());
}

function recipientFrom(value: unknown): string | null {
  if (typeof value !== 'string' || !isValidSuiAddress(value)) return null;
  return normalizeSuiAddress(value);
}

export async function GET(request: Request) {
  const address = new URL(request.url).searchParams.get('address');
  const enabled = faucetEnabled();
  const reserve = enabled ? await reserveStatus() : { funded: false, balanceMist: null as string | null };
  if (!address) {
    return Response.json({ enabled, ...reserve, amountMist: enabled ? amountText() : null });
  }
  const recipient = recipientFrom(address);
  if (!recipient) return Response.json({ error: 'That is not a Sui address.' }, { status: 400 });
  let decision: ReturnType<typeof claimDecision> = { ok: true };
  try {
    decision = await updateClaims(async (table) => claimDecision(table[recipient], Date.now()));
  } catch {
    decision = { ok: true };
  }
  return Response.json({
    enabled,
    ...reserve,
    amountMist: enabled ? amountText() : null,
    nextAt: decision.ok ? null : decision.nextAt,
    inflight: decision.ok ? false : Boolean(decision.inflight),
  });
}

export async function POST(request: Request) {
  if (!faucetEnabled()) {
    return Response.json({ error: 'The in-app drip is not configured.' }, { status: 503 });
  }

  let body: { address?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Send a JSON body with an address.' }, { status: 400 });
  }
  const recipient = recipientFrom(body.address);
  if (!recipient) return Response.json({ error: 'That is not a Sui address.' }, { status: 400 });

  let amount: bigint;
  let keypair;
  try {
    amount = parseFaucetAmount(process.env.FAUCET_AMOUNT_MIST);
    keypair = keypairFromSecret(process.env.FAUCET_PRIVATE_KEY ?? '');
  } catch {
    return Response.json({ error: 'The faucet is not ready.' }, { status: 500 });
  }

  const reserve = await reserveStatus();
  if (!reserve.funded) {
    return Response.json({ error: 'The faucet wallet needs at least 3 SUI before it can send a drip.' }, { status: 503 });
  }

  try {
    const result = await updateClaims(async (table, commit) => {
      const now = Date.now();
      const decision = claimDecision(table[recipient], now);
      if (!decision.ok) {
        return {
          status: decision.inflight ? 409 : 429,
          error: decision.inflight
            ? 'A drip for this address is already in progress.'
            : 'This address already received testnet SUI in the last 24 hours.',
          nextAt: decision.nextAt,
        };
      }

      table[recipient] = { address: recipient, at: now, pending: true };
      commit();

      try {
        const sent = await sendTestnetSui(keypair, recipient, amount);
        if (!sent.ok) {
          delete table[recipient];
          return { status: 502, error: sent.error, digest: sent.digest };
        }
        table[recipient] = { address: recipient, at: Date.now(), digest: sent.digest };
        return { status: 200, digest: sent.digest, amountMist: amount.toString() };
      } catch (error) {
        delete table[recipient];
        commit();
        const message = error instanceof Error ? error.message : 'The drip could not be sent.';
        return { status: 502, error: message };
      }
    });

    const { status, ...payload } = result;
    return Response.json(payload, { status });
  } catch {
    return Response.json({ error: 'The drip could not be sent.' }, { status: 502 });
  }
}

async function reserveStatus(): Promise<{ funded: boolean; balanceMist: string | null }> {
  try {
    const keypair = keypairFromSecret(process.env.FAUCET_PRIVATE_KEY ?? '');
    const client = new SuiGrpcClient({ network: 'testnet', baseUrl: TESTNET_URL });
    const response = await client.getBalance({ owner: keypair.toSuiAddress() });
    const raw = response.balance?.addressBalance || response.balance?.balance || '0';
    const balance = BigInt(raw);
    return { funded: faucetReserveOk(balance), balanceMist: balance.toString() };
  } catch {
    return { funded: false, balanceMist: null };
  }
}

function amountText(): string | null {
  try {
    return parseFaucetAmount(process.env.FAUCET_AMOUNT_MIST).toString();
  } catch {
    return null;
  }
}

async function sendTestnetSui(keypair: ReturnType<typeof keypairFromSecret>, recipient: string, amount: bigint) {
  const client = new SuiGrpcClient({ network: 'testnet', baseUrl: TESTNET_URL });
  const sender = keypair.toSuiAddress();
  const tx = new Transaction();
  tx.setSender(sender);
  const [coin] = tx.splitCoins(tx.gas, [amount]);
  tx.transferObjects([coin], recipient);
  const result = await client.signAndExecuteTransaction({
    signer: keypair,
    transaction: tx,
    include: { effects: true },
  });
  const outcome = readDeployOutcome(result);
  if (!outcome.ok) {
    const error = outcome.error === 'Deploy failed.' ? 'The drip did not land.' : outcome.error;
    return { ok: false as const, error };
  }
  return { ok: true as const, digest: outcome.digest };
}
