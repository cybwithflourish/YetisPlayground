// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useCurrentAccount, useDAppKit } from '@mysten/dapp-kit-react';
import { requestBalanceRefresh } from '@/lib/balance-refresh';
import { explorerTxUrl } from '@/lib/deploy';
import { formatMist, formatWait } from '@/lib/faucet';
import { shortAddress } from '@/lib/packages';
import { useSessionSigner } from './SessionSigner';
import { useActiveNetwork } from './useActiveNetwork';
import { useDismiss } from './useDismiss';

interface FaucetStatus {
  enabled: boolean;
  funded: boolean;
  balanceMist: string | null;
  amountMist: string | null;
  minReserveMist: string | null;
  nextAt: number | null;
  inflight: boolean;
}

const FAUCET_SITE = 'https://faucet.sui.io';
const PAYFRICA = 'https://bridge.payfrica.xyz';

export default function GetSui({ dismissed = false, onOpen }: { dismissed?: boolean; onOpen?: () => void }) {
  const dAppKit = useDAppKit();
  const network = useActiveNetwork();
  const account = useCurrentAccount();
  const session = useSessionSigner();
  const recipient = session.address ?? account?.address ?? null;
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  useDismiss(rootRef, open, () => setOpen(false));
  const [status, setStatus] = useState<FaucetStatus | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [requesting, setRequesting] = useState(false);
  const [message, setMessage] = useState('');
  const [digest, setDigest] = useState<string | null>(null);
  const [balance, setBalance] = useState<string | null>(null);
  const [statusError, setStatusError] = useState(false);

  const refresh = useCallback(async () => {
    const query = recipient ? `?address=${encodeURIComponent(recipient)}` : '';
    const response = await fetch(`/api/faucet${query}`);
    if (!response.ok) {
      setStatusError(true);
      return;
    }
    const body = await response.json() as FaucetStatus;
    setStatusError(false);
    setStatus(body);
  }, [recipient]);

  useEffect(() => {
    if (dismissed) setOpen(false);
  }, [dismissed]);

  useEffect(() => {
    if (!open || network !== 'testnet') return;
    void refresh();
  }, [open, network, refresh]);

  useEffect(() => {
    if (!status?.nextAt || status.nextAt <= Date.now()) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [status?.nextAt]);

  const waiting = status?.nextAt != null && status.nextAt > now;
  const amountLabel = status?.amountMist ? `${formatMist(status.amountMist)} SUI` : 'testnet SUI';
  const reserveFloor = status?.minReserveMist ? formatMist(status.minReserveMist) : '5';

  const request = async () => {
    if (!recipient) return;
    setRequesting(true);
    setMessage('');
    setDigest(null);
    try {
      const response = await fetch('/api/faucet', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ address: recipient }),
      });
      const body = await response.json() as { error?: string; digest?: string; nextAt?: number; amountMist?: string };
      if (!response.ok) {
        setMessage(body.error ?? 'The drip could not be sent.');
        if (body.nextAt) setStatus((current) => current ? { ...current, nextAt: body.nextAt ?? null, inflight: response.status === 409 } : current);
        return;
      }
      setDigest(body.digest ?? null);
      requestBalanceRefresh();
      const sent = body.amountMist ? `${formatMist(body.amountMist)} SUI` : amountLabel;
      setMessage(`Sent ${sent} to ${shortAddress(recipient)}.`);
      setStatus((current) => current ? { ...current, nextAt: Date.now() + 24 * 60 * 60 * 1000, inflight: false } : current);
      const balanceResponse = await dAppKit.getClient('testnet').getBalance({ owner: recipient });
      const mist = balanceResponse.balance.balance;
      setBalance(formatMist(mist));
    } catch {
      setMessage('The drip could not be sent.');
    } finally {
      setRequesting(false);
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => {
          const next = !value;
          if (next) onOpen?.();
          return next;
        })}
        className="h-11 w-full rounded-full bg-white/10 px-3.5 text-[13px] text-white md:h-9 md:w-auto"
      >
        Get Sui
      </button>
      {open && (
        <div
          className="menu-panel static z-40 mt-2 w-full rounded-2xl p-4 text-[13px] leading-relaxed md:absolute md:right-0 md:top-12 md:mt-0 md:w-[min(20rem,calc(100vw-1.5rem))]"
        >
          <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.14em] text-[#A3A39C]">
            {network === 'mainnet' ? 'Mainnet' : 'Testnet'}
          </p>
          {network === 'mainnet' ? (
            <>
              <p>Mainnet SUI is real money. There is no faucet for it.</p>
              <a
                href={PAYFRICA}
                target="_blank"
                rel="noreferrer"
                className="mt-3 flex h-10 items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-semibold"
                style={{ background: 'var(--color-accent)', color: 'var(--color-accent-ink)' }}
              >
                Get Sui from
                <img src="/payfrica.png" alt="" height={18} className="h-[18px] w-auto shrink-0 rounded-[5px] object-contain" />
                Payfrica
              </a>
            </>
          ) : (
            <>
              <p>
                {recipient
                  ? `Testnet coins go to ${shortAddress(recipient)}.`
                  : 'Connect a wallet or import a key. The drip goes to that address.'}
              </p>
              {status?.enabled && status.funded && (
                <button
                  type="button"
                  onClick={() => { void request(); }}
                  disabled={!recipient || requesting || waiting || status.inflight}
                  className="mt-3 h-10 w-full rounded-full text-[13px] font-semibold disabled:opacity-50"
                  style={{ background: 'var(--color-accent)', color: 'var(--color-accent-ink)' }}
                >
                  {requesting ? 'Requesting…' : waiting && status.nextAt ? `Again in ${formatWait(status.nextAt - now)}` : `Request ${amountLabel}`}
                </button>
              )}
              {status?.enabled && !status.funded && (
                <p className="mt-3 text-[#A3A39C]">
                  {status.balanceMist
                    ? `The faucet wallet has ${formatMist(status.balanceMist)} SUI. It needs at least ${reserveFloor} before anyone can request.`
                    : 'The faucet key on the server could not be read.'}
                </p>
              )}
              {status && !status.enabled && (
                <p className="mt-3 text-[#A3A39C]">
                  The in-app drip is off until a testnet faucet key is set on the server.
                </p>
              )}
              {!status && statusError && (
                <p className="mt-3 text-[#A3A39C]">The faucet status could not be loaded.</p>
              )}
              {message && <p className="mt-2" style={{ color: digest ? '#F4F4F2' : '#F0A0A0' }}>{message}</p>}
              {digest && (
                <a className="mt-1 inline-block underline" href={explorerTxUrl('testnet', digest)} target="_blank" rel="noreferrer">
                  Transaction
                </a>
              )}
              {balance && <p className="mt-2">Balance {balance} SUI</p>}
              <a href={FAUCET_SITE} target="_blank" rel="noreferrer" className="mt-3 inline-block underline">
                Need more? Open the Sui faucet
              </a>
            </>
          )}
        </div>
      )}
    </div>
  );
}
