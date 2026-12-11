// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useDAppKit } from '@mysten/dapp-kit-react';
import { isValidSuiAddress } from '@mysten/sui/utils';
import { useSessionSigner } from '@/components/SessionSigner';
import { requestBalanceRefresh } from '@/lib/balance-refresh';
import { compilePackage } from '@/lib/compiler';
import { explorerObjectUrl, explorerTxUrl } from '@/lib/deploy';
import { deploymentsFor, readDeployments, rememberDeployment, saveDeployments, type DeploymentRecord } from '@/lib/deployments';
import {
  buildMoveCall,
  buildUpgradeTransaction,
  callParameters,
  describeType,
  packageModules,
  placeholderFor,
  readExecution,
  type ExecutionView,
  type MoveFunctionView,
  type MoveModuleView,
} from '@/lib/interact';
import { shortAddress } from '@/lib/packages';
import type { FileMap, NetworkName, ProjectOrigin } from '@/lib/types';

export default function InteractPanel({
  projectId,
  network,
  packageId,
  files,
  origin,
  onClose,
  onUpgraded,
}: {
  projectId: string;
  network: NetworkName;
  packageId: string | null;
  files: FileMap;
  origin?: ProjectOrigin;
  onClose: () => void;
  onUpgraded: (packageId: string) => void;
}) {
  const dAppKit = useDAppKit();
  const session = useSessionSigner();
  const [draft, setDraft] = useState(packageId ?? '');
  const [loadedId, setLoadedId] = useState('');
  const [modules, setModules] = useState<MoveModuleView[]>([]);
  const [moduleName, setModuleName] = useState('');
  const [functionName, setFunctionName] = useState('');
  const [typeArguments, setTypeArguments] = useState('');
  const [values, setValues] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [calling, setCalling] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ExecutionView | null>(null);
  const [objects, setObjects] = useState<{ objectId: string; type: string }[]>([]);
  const [objectsError, setObjectsError] = useState('');
  const [records, setRecords] = useState<DeploymentRecord[]>([]);
  const [capDraft, setCapDraft] = useState('');

  const saved = useMemo(
    () => deploymentsFor(records, projectId, network).find((record) => record.packageId === loadedId),
    [records, projectId, network, loadedId],
  );
  const selectedModule = modules.find((item) => item.name === moduleName) ?? modules[0];
  const selected = selectedModule?.functions.find((item) => item.name === functionName) ?? selectedModule?.functions[0];
  const parameters = selected ? callParameters(selected) : [];

  useEffect(() => {
    setRecords(readDeployments(localStorage));
  }, [projectId, network]);

  const loadPackage = useCallback(async (id: string) => {
    const packageIdValue = id.trim();
    if (!isValidSuiAddress(packageIdValue)) {
      setError('A package id is a Sui address.');
      return;
    }
    setLoading(true);
    setError('');
    setResult(null);
    try {
      const response = await dAppKit.getClient(network).movePackageService.getPackage({
        packageId: packageIdValue,
        selector: { oneofKind: undefined },
      });
      const next = packageModules(response.response.package);
      if (next.length === 0) {
        setError('That package has no modules on this network.');
        setModules([]);
        return;
      }
      setLoadedId(packageIdValue);
      setModules(next);
      setModuleName(next[0].name);
      setFunctionName(next[0].functions[0]?.name ?? '');
      setValues([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The package could not be read.');
    } finally {
      setLoading(false);
    }
  }, [dAppKit, network]);

  useEffect(() => {
    if (!packageId) return;
    setDraft(packageId);
    void loadPackage(packageId);
  }, [packageId, loadPackage]);

  const refreshObjects = async (owner: string) => {
    setObjectsError('');
    try {
      const page = await dAppKit.getClient(network).listOwnedObjects({ owner, limit: 50 });
      setObjects(page.objects.map((object) => ({ objectId: object.objectId, type: object.type })));
    } catch (err) {
      setObjectsError(err instanceof Error ? err.message : 'Owned objects could not be loaded.');
    }
  };

  const owner = session.address;
  useEffect(() => {
    if (!owner) {
      setObjects([]);
      return;
    }
    void refreshObjects(owner);
    // Refresh when the signer or network changes. Calls below refresh again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, network]);

  const run = async (mode: 'call' | 'inspect') => {
    if (!selected) return;
    const sender = session.address ?? '0x0000000000000000000000000000000000000000000000000000000000000000';
    if (mode === 'call' && !session.address) {
      setError('Connect a wallet, create a burner, or import a key to send a transaction.');
      return;
    }
    setCalling(true);
    setError('');
    try {
      const tx = buildMoveCall({
        packageId: loadedId,
        module: selected.module,
        functionName: selected.name,
        sender,
        typeArguments: typeArguments.split(',').map((item) => item.trim()).filter(Boolean),
        parameters,
        values,
      });
      const client = dAppKit.getClient(network);
      const include = { effects: true, events: true, objectTypes: true, commandResults: true } as const;
      const executed = mode === 'inspect'
        ? await client.simulateTransaction({
          transaction: tx,
          checksEnabled: selected.visibility !== 'private',
          include,
        })
        : session.keypair
          ? await client.signAndExecuteTransaction({ signer: session.keypair, transaction: tx, include })
          : await (async () => {
            const signed = await dAppKit.signAndExecuteTransaction({ transaction: tx, network });
            const digest = signed.$kind === 'Transaction' ? signed.Transaction.digest : signed.FailedTransaction.digest;
            return client.getTransaction({ digest, include });
          })();
      const view = readExecution(executed);
      setResult(view);
      if (view.upgradeCapId) storeCap(loadedId, view.upgradeCapId, view.digest);
      requestBalanceRefresh();
      if (session.address) void refreshObjects(session.address);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The call failed.');
    } finally {
      setCalling(false);
    }
  };

  const storeCap = (id: string, upgradeCapId: string, digest?: string) => {
    const next = rememberDeployment(readDeployments(localStorage), {
      projectId,
      network,
      packageId: id,
      upgradeCapId,
      digest,
      at: Date.now(),
    });
    saveDeployments(localStorage, next);
    setRecords(next);
  };

  const upgrade = async () => {
    const cap = saved?.upgradeCapId || capDraft.trim();
    if (!loadedId || !cap) {
      setError('Save an UpgradeCap id for this package before upgrading.');
      return;
    }
    if (!session.address) {
      setError('Connect a wallet or key to upgrade.');
      return;
    }
    setCalling(true);
    setError('');
    try {
      const built = await compilePackage(files, { network, origin, intent: 'upgrade', packageId: loadedId });
      if (!built.success || !built.modules || !built.dependencies || !built.digest) {
        setError(built.error ?? 'The upgrade build failed.');
        return;
      }
      const digest = built.digest.match(/.{1,2}/g)?.map((byte) => Number.parseInt(byte, 16)) ?? [];
      const tx = buildUpgradeTransaction({
        modules: built.modules,
        dependencies: built.dependencies,
        packageId: loadedId,
        upgradeCapId: cap,
        sender: session.address,
        digest,
      });
      const client = dAppKit.getClient(network);
      const include = { effects: true, events: true, objectTypes: true } as const;
      const executed = session.keypair
        ? await client.signAndExecuteTransaction({ signer: session.keypair, transaction: tx, include })
        : await dAppKit.signAndExecuteTransaction({ transaction: tx, network });
      const view = readExecution(executed);
      setResult(view);
      if (view.ok && view.packageId) {
        storeCap(view.packageId, cap, view.digest);
        onUpgraded(view.packageId);
      }
      requestBalanceRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The upgrade failed.');
    } finally {
      setCalling(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col text-[13px]" style={{ background: 'var(--color-surface)' }}>
      <div className="flex items-center justify-between px-3 py-3">
        <p className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--color-ink-subtle)' }}>Interact</p>
        <button type="button" aria-label="Hide interact" title="Hide interact" onClick={onClose} className="h-11 w-11 rounded-md md:h-7 md:w-7" style={{ color: 'var(--color-ink-subtle)' }}>×</button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-3 pb-4">
        <form className="flex flex-col gap-2" onSubmit={(event) => { event.preventDefault(); void loadPackage(draft); }}>
          <label className="text-[12px]" style={{ color: 'var(--color-ink-subtle)' }}>Package id</label>
          <input
            aria-label="Package id"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="0x…"
            className="h-11 rounded-xl border px-3 md:h-10"
            style={{ background: 'var(--color-canvas)', color: 'var(--color-ink-strong)', borderColor: 'var(--color-hairline)' }}
          />
          <button type="submit" disabled={loading} className="h-11 rounded-full text-[13px] font-semibold disabled:opacity-50 md:h-9" style={{ background: 'var(--color-ink-strong)', color: 'var(--color-canvas)' }}>
            {loading ? 'Reading…' : 'Load package'}
          </button>
        </form>
        {deploymentsFor(records, projectId, network).length > 0 && (
          <div className="flex flex-col gap-1">
            <p className="text-[12px]" style={{ color: 'var(--color-ink-subtle)' }}>Published from this project</p>
            {deploymentsFor(records, projectId, network).slice(0, 4).map((record) => (
              <button key={record.packageId} type="button" onClick={() => { setDraft(record.packageId); void loadPackage(record.packageId); }} className="truncate text-left underline" style={{ color: 'var(--color-accent-soft)' }}>
                {shortAddress(record.packageId)}{record.upgradeCapId ? ' · cap saved' : ''}
              </button>
            ))}
          </div>
        )}
        {selectedModule && selected && (
          <>
            <label className="flex flex-col gap-1">
              Module
              <select aria-label="Module" value={selected.module} onChange={(event) => { setModuleName(event.target.value); setFunctionName(''); setValues([]); }} className="h-11 rounded-xl border px-2 md:h-10" style={{ background: 'var(--color-canvas)', borderColor: 'var(--color-hairline)' }}>
                {modules.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              Function
              <select aria-label="Function" value={selected.name} onChange={(event) => { setFunctionName(event.target.value); setValues([]); }} className="h-11 rounded-xl border px-2 md:h-10" style={{ background: 'var(--color-canvas)', borderColor: 'var(--color-hairline)' }}>
                {selectedModule.functions.map((item) => (
                  <option key={item.name} value={item.name}>{item.name}{item.isEntry ? ' · entry' : ''}</option>
                ))}
              </select>
            </label>
            <p style={{ color: 'var(--color-ink-subtle)' }}>{signature(selected)}</p>
            {selected.typeParameterCount > 0 && (
              <input aria-label="Type arguments" value={typeArguments} onChange={(event) => setTypeArguments(event.target.value)} placeholder="0x2::sui::SUI" className="h-11 rounded-xl border px-3 md:h-10" style={{ background: 'var(--color-canvas)', borderColor: 'var(--color-hairline)' }} />
            )}
            {parameters.map((parameter, index) => parameter.txContext ? null : (
              <label key={`${parameter.label}-${index}`} className="flex flex-col gap-1">
                <span>{parameter.label} · {describeType(parameter.type)}</span>
                <input
                  aria-label={describeType(parameter.type)}
                  value={values[index] ?? ''}
                  placeholder={placeholderFor(parameter.kind)}
                  onChange={(event) => {
                    const next = [...values];
                    next[index] = event.target.value;
                    setValues(next);
                  }}
                  className="h-11 rounded-xl border px-3 md:h-10"
                  style={{ background: 'var(--color-canvas)', borderColor: 'var(--color-hairline)' }}
                />
              </label>
            ))}
            <div className="flex gap-2">
              <button type="button" disabled={calling || selected.visibility === 'private'} title={selected.visibility === 'private' ? 'A signed call needs a public or entry function.' : 'Sign and execute'} onClick={() => { void run('call'); }} className="h-11 flex-1 rounded-full text-[13px] font-semibold disabled:opacity-40 md:h-9" style={{ background: 'var(--color-accent)', color: 'var(--color-accent-ink)' }}>
                {calling ? 'Running…' : 'Call'}
              </button>
              <button type="button" disabled={calling} title="Read-only dev inspect" onClick={() => { void run('inspect'); }} className="h-11 flex-1 rounded-full text-[13px] font-semibold disabled:opacity-40 md:h-9" style={{ background: 'var(--color-surface-2)', color: 'var(--color-ink-strong)' }}>
                Dev inspect
              </button>
            </div>
          </>
        )}
        {error && <p style={{ color: 'var(--color-danger)' }}>{error}</p>}
        {result && <ResultView network={network} result={result} />}
        <div className="border-t pt-3" style={{ borderColor: 'var(--color-hairline)' }}>
          <p className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--color-ink-subtle)' }}>Upgrade</p>
          <p className="mt-2" style={{ color: 'var(--color-ink-subtle)' }}>
            {saved?.upgradeCapId ? `UpgradeCap ${shortAddress(saved.upgradeCapId)} is saved for this package.` : 'Paste an UpgradeCap id to upgrade a package you published before.'}
          </p>
          <input aria-label="UpgradeCap id" value={capDraft} onChange={(event) => setCapDraft(event.target.value)} placeholder={saved?.upgradeCapId ?? '0x…'} className="mt-2 h-11 w-full rounded-xl border px-3 md:h-10" style={{ background: 'var(--color-canvas)', borderColor: 'var(--color-hairline)' }} />
          <button type="button" disabled={calling || !loadedId} title="Build an upgrade and publish it with the saved cap" onClick={() => { void upgrade(); }} className="mt-2 h-11 w-full rounded-full text-[13px] font-semibold disabled:opacity-40 md:h-9" style={{ background: 'var(--color-ink-strong)', color: 'var(--color-canvas)' }}>
            Upgrade package
          </button>
        </div>
        <div className="border-t pt-3" style={{ borderColor: 'var(--color-hairline)' }}>
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--color-ink-subtle)' }}>Owned objects</p>
            {session.address && <button type="button" className="underline" onClick={() => { void refreshObjects(session.address ?? ''); }}>Refresh</button>}
          </div>
          {!session.address && <p className="mt-2" style={{ color: 'var(--color-ink-subtle)' }}>Connect an account to list its objects.</p>}
          {objectsError && <p className="mt-2" style={{ color: 'var(--color-danger)' }}>{objectsError}</p>}
          <ul className="mt-2 flex flex-col gap-2">
            {objects.map((object) => (
              <li key={object.objectId}>
                <a className="underline" href={explorerObjectUrl(network, object.objectId)} target="_blank" rel="noreferrer">{shortAddress(object.objectId)}</a>
                <span className="mt-0.5 block truncate" style={{ color: 'var(--color-ink-subtle)' }}>{object.type}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function signature(fn: MoveFunctionView): string {
  const args = callParameters(fn).filter((item) => !item.txContext).map((item) => describeType(item.type)).join(', ');
  const returns = fn.returns.map(describeType).join(', ');
  return `${fn.visibility}${fn.isEntry ? ' entry' : ''} (${args})${returns ? `: ${returns}` : ''}`;
}

function ResultView({ network, result }: { network: NetworkName; result: ExecutionView }) {
  return (
    <div className="rounded-xl border p-3" style={{ borderColor: 'var(--color-hairline)' }}>
      <p style={{ color: result.ok ? 'var(--color-ink-strong)' : 'var(--color-danger)' }}>{result.ok ? 'Succeeded' : result.error}</p>
      {result.gas && <p className="mt-1">Gas {result.gas}</p>}
      {result.returns.length > 0 && <p className="mt-1 break-all">Return {result.returns.join(', ')}</p>}
      {result.events.map((event) => (
        <p key={`${event.type}-${event.json}`} className="mt-1 break-all">{event.type} {event.json}</p>
      ))}
      {result.created.map((object) => (
        <p key={object.objectId} className="mt-1 break-all">Created {object.type ?? 'object'} {object.objectId}</p>
      ))}
      <p className="mt-2 flex gap-3">
        {result.digest && <a className="underline" href={explorerTxUrl(network, result.digest)} target="_blank" rel="noreferrer">Transaction</a>}
        {result.packageId && <a className="underline" href={explorerObjectUrl(network, result.packageId)} target="_blank" rel="noreferrer">Package</a>}
      </p>
    </div>
  );
}
