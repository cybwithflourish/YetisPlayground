// SPDX-License-Identifier: GPL-3.0-only

import { SuiGrpcClient } from '@mysten/sui/grpc';
import { Transaction } from '@mysten/sui/transactions';
import { isValidSuiAddress, normalizeSuiAddress } from '@mysten/sui/utils';
import { readDeployOutcome } from '@/lib/deploy';
import { clientIp, faucetLimitsFromEnv, faucetReserveOk, lowReserveMessage, MIN_FAUCET_RESERVE_MIST, MSG_STORE } from '@/lib/faucet';
import { enforceDrip, readClaimGate } from '@/lib/faucet-enforce';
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

function configuredLimits() {
  try {
    return faucetLimitsFromEnv();
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const address = new URL(request.url).searchParams.get('address');
  const enabled = faucetEnabled();
  const config = configuredLimits();
  const minimum = config?.minimum ?? MIN_FAUCET_RESERVE_MIST;
  const reserve = enabled ? await reserveStatus(minimum) : { funded: false, balanceMist: null as string | null };
  const base = {
    enabled,
    ...reserve,
    amountMist: enabled && config ? config.amount.toString() : null,
    minReserveMist: minimum.toString(),
  };
  if (!address) return Response.json(base);
  const recipient = recipientFrom(address);
  if (!recipient) return Response.json({ error: 'That is not a Sui address.' }, { status: 400 });
  const gate = await readClaimGate(recipient);
  if (gate.state === 'down') return Response.json({ error: MSG_STORE }, { status: 503 });
  return Response.json({
    ...base,
    nextAt: gate.state === 'wait' ? gate.nextAt : null,
    inflight: gate.state === 'wait' ? gate.inflight : false,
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

  const config = configuredLimits();
  if (!config) return Response.json({ error: 'The faucet is not ready.' }, { status: 500 });

  let keypair;
  try {
    keypair = keypairFromSecret(process.env.FAUCET_PRIVATE_KEY ?? '');
  } catch {
    return Response.json({ error: 'The faucet is not ready.' }, { status: 500 });
  }

  const reserve = await reserveStatus(config.minimum);
  if (!reserve.funded) {
    return Response.json({ error: lowReserveMessage(config.minimum) }, { status: 503 });
  }

  try {
    const result = await enforceDrip({
      address: recipient,
      ip: clientIp(request.headers),
      amount: config.amount,
      limits: config.limits,
      send: () => sendTestnetSui(keypair, recipient, config.amount),
    });
    const { status, ...payload } = result;
    return Response.json(payload, { status });
  } catch {
    return Response.json({ error: 'The drip could not be sent.' }, { status: 502 });
  }
}

async function reserveStatus(minimum: bigint): Promise<{ funded: boolean; balanceMist: string | null }> {
  try {
    const keypair = keypairFromSecret(process.env.FAUCET_PRIVATE_KEY ?? '');
    const client = new SuiGrpcClient({ network: 'testnet', baseUrl: TESTNET_URL });
    const response = await client.getBalance({ owner: keypair.toSuiAddress() });
    const raw = response.balance?.balance || '0';
    const balance = BigInt(raw);
    return { funded: faucetReserveOk(balance, minimum), balanceMist: balance.toString() };
  } catch {
    return { funded: false, balanceMist: null };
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
