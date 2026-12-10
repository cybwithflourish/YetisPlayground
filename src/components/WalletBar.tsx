// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useState } from 'react';
import { useCurrentAccount, useDAppKit, useWalletConnection } from '@mysten/dapp-kit-react';
import { ConnectButton } from '@mysten/dapp-kit-react/ui';
import { shortAddress } from '@/lib/packages';
import type { NetworkName } from '@/lib/types';
import GetSui from './GetSui';
import { useSessionSigner } from './SessionSigner';
import { useActiveNetwork } from './useActiveNetwork';

export default function WalletBar({ prominent = false }: { prominent?: boolean }) {
  const dAppKit = useDAppKit();
  const account = useCurrentAccount();
  const connection = useWalletConnection();
  const network = useActiveNetwork();
  const session = useSessionSigner();
  const [open, setOpen] = useState(false);
  const [networkOpen, setNetworkOpen] = useState(false);
  const [secret, setSecret] = useState('');

  const walletName = connection.wallet?.name ?? 'Wallet';
  const method = session.address
    ? { label: 'Imported key', address: session.address }
    : account
      ? { label: walletName, address: account.address }
      : null;

  const importSecret = () => {
    if (!session.importKey(secret)) return;
    setSecret('');
  };

  return (
    <div className="flex items-center gap-2 flex-wrap justify-end">
      <div className="relative">
        <button
          type="button"
          aria-label="Network"
          aria-expanded={networkOpen}
          onClick={() => {
            setOpen(false);
            setNetworkOpen((value) => !value);
          }}
          className="h-9 pl-3.5 pr-3 rounded-full text-[13px] bg-white/10 text-white inline-flex items-center gap-1.5"
        >
          {network === 'mainnet' ? 'Mainnet' : 'Testnet'}
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style={{ transform: networkOpen ? 'rotate(180deg)' : undefined }}>
            <path d="M2.5 4.5 L6 8 L9.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        {networkOpen && (
          <div
            className="menu-panel absolute left-0 top-12 z-40 w-44 rounded-2xl p-2 text-[13px]"
          >
            <p className="px-2 pt-1 pb-2 text-[11px] font-medium uppercase tracking-[0.14em] text-[#A3A39C]">Network</p>
            {(['testnet', 'mainnet'] as NetworkName[]).map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => {
                  dAppKit.switchNetwork(name);
                  setNetworkOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-xl px-2 py-2 text-left hover:bg-white/10"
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

      <div className="relative">
        <button
          type="button"
          onClick={() => {
            setNetworkOpen(false);
            setOpen((value) => !value);
          }}
          className={`h-9 max-w-[11rem] truncate overflow-hidden px-3.5 rounded-full text-[13px] font-semibold sm:max-w-[16rem] ${prominent ? '' : 'bg-white/10 text-white'}`}
          style={prominent ? { background: 'var(--color-accent)', color: 'var(--color-accent-ink)' } : undefined}
        >
          {method ? `${method.label} ${shortAddress(method.address)}` : 'Connect'}
        </button>
        {open && (
          <div
            className="menu-panel absolute right-0 top-12 z-40 w-[min(20rem,calc(100vw-1.5rem))] rounded-2xl p-4 text-[13px] leading-relaxed"
          >
            <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.14em] text-[#A3A39C]">Account</p>
            {session.address ? (
              <>
                <p>Signed in with an imported key. Deploy and the faucet use {shortAddress(session.address)}. It stays in this browser until you disconnect, and it is not sent to a server.</p>
                <button
                  type="button"
                  onClick={() => { session.clear(); setOpen(false); }}
                  className="mt-3 h-9 px-3 rounded-full text-[13px] bg-white/10"
                >
                  Disconnect
                </button>
                {account ? (
                  <div className="mt-3 border-t pt-3" style={{ borderColor: 'var(--color-panel-line)' }}>
                    <p>{walletName} is also connected. The imported key is the one that signs.</p>
                    <button
                      type="button"
                      onClick={() => { void dAppKit.disconnectWallet(); }}
                      className="mt-3 h-9 px-3 rounded-full text-[13px] bg-white/10"
                    >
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
                <button
                  type="button"
                  onClick={() => { void dAppKit.disconnectWallet(); setOpen(false); }}
                  className="mt-3 h-9 px-3 rounded-full text-[13px] bg-white/10"
                >
                  Disconnect
                </button>
                <KeyForm secret={secret} setSecret={setSecret} onSubmit={importSecret} error={session.error} />
              </>
            ) : (
              <>
                <p className="mb-2">Connect a Sui wallet, or import a key for this tab.</p>
                <ConnectButton />
                <KeyForm secret={secret} setSecret={setSecret} onSubmit={importSecret} error={session.error} />
              </>
            )}
          </div>
        )}
      </div>
    </div>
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
        className="h-10 rounded-xl px-3 bg-[#2A2926] text-[#F4F4F2]"
      />
      <button
        type="submit"
        className="h-9 rounded-full text-[13px] font-semibold"
        style={{ background: 'var(--color-accent)', color: 'var(--color-accent-ink)' }}
      >
        Use this key
      </button>
      {error && <p className="text-[#F0A0A0]">{error}</p>}
    </form>
  );
}
