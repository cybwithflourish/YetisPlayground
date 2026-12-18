// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useCurrentAccount, useDAppKit, useWalletConnection } from '@mysten/dapp-kit-react';
import { ConnectButton } from '@mysten/dapp-kit-react/ui';
import { BALANCE_REFRESH } from '@/lib/balance-refresh';
import { formatMist, formatMistCompact } from '@/lib/faucet';
import { shortAddress } from '@/lib/packages';
import type { NetworkName } from '@/lib/types';
import GetSui from './GetSui';
import { useSessionSigner } from './SessionSigner';
import { useActiveNetwork } from './useActiveNetwork';
import { useDismiss } from './useDismiss';

export default function WalletBar({ prominent = false }: { prominent?: boolean }) {
  const dAppKit = useDAppKit();
  const account = useCurrentAccount();
  const connection = useWalletConnection();
  const network = useActiveNetwork();
  const session = useSessionSigner();
  const [open, setOpen] = useState(false);
  const [networkOpen, setNetworkOpen] = useState(false);
  const [secret, setSecret] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState('');
  const networkRef = useRef<HTMLDivElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);
  useDismiss(networkRef, networkOpen, () => setNetworkOpen(false));
  useDismiss(accountRef, open, () => setOpen(false));

  const walletName = connection.wallet?.name ?? 'Wallet';
  const method = session.address
    ? { label: session.kind === 'burner' ? 'Burner' : 'Imported key', address: session.address }
    : account
      ? { label: walletName, address: account.address }
      : null;
  const mist = useLiveBalance(method?.address ?? null, network);
  const balance = mist === null ? null : formatMist(mist);
  const compact = mist === null ? null : formatMistCompact(mist);

  const copy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
    } catch {
      setCopied('');
    }
  };

  const importSecret = () => {
    if (!session.importKey(secret)) return;
    setSecret('');
    setRevealed(false);
  };

  return (
    <div className="flex w-full flex-col gap-2 md:w-auto md:flex-row md:items-center md:justify-end">
      <div ref={networkRef} className="relative w-full md:w-auto">
        <button
          type="button"
          aria-label="Network"
          aria-haspopup="menu"
          aria-expanded={networkOpen}
          onClick={() => {
            setOpen(false);
            setNetworkOpen((value) => !value);
          }}
          className="inline-flex h-11 w-full items-center justify-between gap-1.5 rounded-full bg-white/10 px-3.5 text-[13px] text-white md:h-9 md:w-auto md:justify-start"
        >
          {network === 'mainnet' ? 'Mainnet' : 'Testnet'}
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style={{ transform: networkOpen ? 'rotate(180deg)' : undefined }}>
            <path d="M2.5 4.5 L6 8 L9.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        {networkOpen && (
          <div className="menu-panel static z-40 mt-2 w-full rounded-2xl p-2 text-[13px] md:absolute md:left-0 md:top-12 md:mt-0 md:w-44">
            <p className="px-2 pb-2 pt-1 text-[11px] font-medium uppercase tracking-[0.14em] text-[#A3A39C]">Network</p>
            {(['testnet', 'mainnet'] as NetworkName[]).map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => {
                  dAppKit.switchNetwork(name);
                  setNetworkOpen(false);
                }}
                className="flex min-h-11 w-full items-center justify-between rounded-xl px-2 py-2 text-left hover:bg-white/10 md:min-h-0"
              >
                {name === 'mainnet' ? 'Mainnet' : 'Testnet'}
                {network === name ? <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--color-accent-soft)' }} /> : <span className="h-1.5 w-1.5" />}
              </button>
            ))}
          </div>
        )}
      </div>

      <GetSui
        dismissed={networkOpen || open}
        onOpen={() => { setNetworkOpen(false); setOpen(false); }}
      />

      <div ref={accountRef} className="relative w-full md:w-auto">
        {method ? (
          <div className={`flex h-11 overflow-hidden rounded-full text-[13px] md:h-9 ${prominent ? '' : 'bg-white/10 text-white'}`} style={prominent ? { background: 'var(--color-accent)', color: 'var(--color-accent-ink)' } : undefined}>
            <button
              type="button"
              title="Copy address"
              onClick={() => { void copy(method.address, 'address'); }}
              className="flex min-w-0 flex-1 items-center gap-1.5 px-3.5 text-left"
            >
              <span className="truncate">{shortAddress(method.address)}</span>
              <span className="shrink-0 opacity-80" title={balance ? `${balance} SUI` : undefined}>{compact === null ? '…' : `${compact} SUI`}</span>
            </button>
            <button
              type="button"
              aria-label="Account menu"
              aria-expanded={open}
              title="Open account menu"
              onClick={() => {
                setNetworkOpen(false);
                setOpen((value) => !value);
              }}
              className="inline-flex w-11 items-center justify-center border-l border-white/15 md:w-8"
            >
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style={{ transform: open ? 'rotate(180deg)' : undefined }}>
                <path d="M2.5 4.5 L6 8 L9.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setNetworkOpen(false);
              setOpen((value) => !value);
            }}
            className={`h-11 w-full rounded-full px-3.5 text-[13px] font-semibold md:h-9 md:w-auto ${prominent ? '' : 'bg-white/10 text-white'}`}
            style={prominent ? { background: 'var(--color-accent)', color: 'var(--color-accent-ink)' } : undefined}
          >
            Connect
          </button>
        )}
        {open && (
          <div className="menu-panel static z-40 mt-2 w-full rounded-2xl p-4 text-[13px] leading-relaxed md:absolute md:right-0 md:top-12 md:mt-0 md:w-[min(20rem,calc(100vw-1.5rem))]">
            <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.14em] text-[#A3A39C]">Account</p>
            {session.address ? (
              <>
                <p>
                  {session.kind === 'burner'
                    ? `Signed in with a burner wallet. Deploy and the faucet use ${shortAddress(session.address)}. The key stays in this browser.`
                    : `Signed in with an imported key. Deploy and the faucet use ${shortAddress(session.address)}. It stays in this browser until you disconnect, and it is not sent to a server.`}
                </p>
                <p className="mt-2">{balance === null ? 'Balance is loading.' : `Balance ${balance} SUI`}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => { void copy(session.address ?? '', 'address'); }} className="h-11 rounded-full bg-white/10 px-3 md:h-9">
                    {copied === 'address' ? 'Copied' : 'Copy address'}
                  </button>
                  <button type="button" onClick={() => { session.clear(); setOpen(false); setRevealed(false); }} className="h-11 rounded-full bg-white/10 px-3 md:h-9">
                    Disconnect
                  </button>
                </div>
                {session.kind === 'burner' && session.secret && (
                  <div className="mt-3 border-t pt-3" style={{ borderColor: 'var(--color-panel-line)' }}>
                    <button type="button" onClick={() => setRevealed((value) => !value)} className="h-11 rounded-full bg-white/10 px-3 md:h-9">
                      {revealed ? 'Hide key' : 'Reveal key'}
                    </button>
                    {revealed && (
                      <>
                        <p className="mt-2 break-all" style={{ fontFamily: 'var(--font-mono)' }}>{session.secret}</p>
                        <button type="button" onClick={() => { void copy(session.secret ?? '', 'key'); }} className="mt-2 h-11 rounded-full bg-white/10 px-3 md:h-9">
                          {copied === 'key' ? 'Copied' : 'Copy key'}
                        </button>
                      </>
                    )}
                    <a className="mt-3 block w-fit underline underline-offset-2" href={`https://faucet.sui.io/?address=${session.address}`} target="_blank" rel="noreferrer">
                      Request testnet SUI
                    </a>
                  </div>
                )}
                {account ? (
                  <div className="mt-3 border-t pt-3" style={{ borderColor: 'var(--color-panel-line)' }}>
                    <p>{walletName} is also connected. The {session.kind === 'burner' ? 'burner' : 'imported key'} is the one that signs.</p>
                    <button type="button" onClick={() => { void dAppKit.disconnectWallet(); }} className="mt-3 h-11 rounded-full bg-white/10 px-3 text-[13px] md:h-9">
                      Disconnect {walletName}
                    </button>
                  </div>
                ) : (
                  <div className="mt-3 border-t pt-3" style={{ borderColor: 'var(--color-panel-line)' }}>
                    <p className="mb-2">Connect a wallet instead. Disconnect the key first if you want the wallet to sign.</p>
                    <ConnectButton />
                  </div>
                )}
              </>
            ) : account ? (
              <>
                <p>Signed in with {walletName}. Deploy and the faucet use {shortAddress(account.address)}.</p>
                <p className="mt-2">{balance === null ? 'Balance is loading.' : `Balance ${balance} SUI`}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => { void copy(account.address, 'address'); }} className="h-11 rounded-full bg-white/10 px-3 md:h-9">
                    {copied === 'address' ? 'Copied' : 'Copy address'}
                  </button>
                  <button type="button" onClick={() => { void dAppKit.disconnectWallet(); setOpen(false); }} className="h-11 rounded-full bg-white/10 px-3 md:h-9">
                    Disconnect
                  </button>
                </div>
                <BurnerButton onCreate={() => { session.createBurner(); setOpen(false); }} />
                <KeyForm secret={secret} setSecret={setSecret} onSubmit={importSecret} error={session.error} />
              </>
            ) : (
              <>
                <p className="mb-2">Connect a Sui wallet, create a burner for testnet, or import a key for this browser.</p>
                <ConnectButton />
                <BurnerButton onCreate={() => { session.createBurner(); setRevealed(false); }} />
                <KeyForm secret={secret} setSecret={setSecret} onSubmit={importSecret} error={session.error} />
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function useLiveBalance(owner: string | null, network: NetworkName) {
  const dAppKit = useDAppKit();
  const [mist, setMist] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!owner) {
      setMist(null);
      return;
    }
    try {
      const response = await dAppKit.getClient(network).getBalance({ owner });
      setMist(response.balance?.balance || '0');
    } catch {
      setMist(null);
    }
  }, [dAppKit, network, owner]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const refresh = () => { void load(); };
    window.addEventListener(BALANCE_REFRESH, refresh);
    return () => window.removeEventListener(BALANCE_REFRESH, refresh);
  }, [load]);
  return mist;
}

function BurnerButton({ onCreate }: { onCreate: () => void }) {
  return (
    <button
      type="button"
      onClick={onCreate}
      className="mt-3 h-11 w-full rounded-full text-[13px] font-semibold md:h-9"
      style={{ background: 'var(--color-accent)', color: 'var(--color-accent-ink)' }}
    >
      Create burner wallet
    </button>
  );
}

function KeyForm({
  secret,
  setSecret,
  onSubmit,
  error,
}: {
  secret: string;
  setSecret: (value: string) => void;
  onSubmit: () => void;
  error: string | null;
}) {
  return (
    <form
      className="mt-3 flex flex-col gap-2 border-t pt-3"
      style={{ borderColor: 'var(--color-panel-line)' }}
      onSubmit={(event) => { event.preventDefault(); onSubmit(); }}
    >
      <p>Or import a key. It stays in this browser until you disconnect, and it is not sent to a server.</p>
      <input
        type="password"
        autoComplete="off"
        spellCheck={false}
        aria-label="Private key"
        placeholder="suiprivkey…, hex, or recovery phrase"
        value={secret}
        onChange={(event) => setSecret(event.target.value)}
        className="h-11 rounded-xl bg-[#2A2926] px-3 text-[#F4F4F2] md:h-10"
      />
      <button
        type="submit"
        className="h-11 rounded-full text-[13px] font-semibold md:h-9"
        style={{ background: 'var(--color-accent)', color: 'var(--color-accent-ink)' }}
      >
        Use this key
      </button>
      {error && <p className="text-[#F0A0A0]">{error}</p>}
    </form>
  );
}
