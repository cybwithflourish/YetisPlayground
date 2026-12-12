// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useCurrentAccount, useDAppKit } from '@mysten/dapp-kit-react';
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
  wide = false,
  expanded = false,
  canExpand = false,
  onToggleExpand,
  onClose,
  onUpgraded,
}: {
  projectId: string;
  network: NetworkName;
  packageId: string | null;
  files: FileMap;
  origin?: ProjectOrigin;
  /** Two-column layout once the drawer is wide enough. */
  wide?: boolean;
  expanded?: boolean;
  canExpand?: boolean;
  onToggleExpand?: () => void;
  onClose: () => void;
  onUpgraded: (packageId: string) => void;
}) {
  const dAppKit = useDAppKit();
  const session = useSessionSigner();
  const account = useCurrentAccount();
  // Same precedence as the top bar and Deploy: a burner or imported key signs first, then the connected wallet.
  const activeAddress = session.address ?? account?.address ?? null;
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
    // packageId changes after a deploy or upgrade, which just saved a new record.
    setRecords(readDeployments(localStorage));
  }, [projectId, network, packageId]);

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

  const owner = activeAddress;
  useEffect(() => {
    if (!owner) {
      setObjects([]);
      return;
    }
    void refreshObjects(owner);
    // Refresh when the signer, network or published package changes. Calls below refresh again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, network, packageId]);

  const run = async (mode: 'call' | 'inspect') => {
    if (!selected) return;
    const sender = activeAddress ?? '0x0000000000000000000000000000000000000000000000000000000000000000';
    if (mode === 'call' && !activeAddress) {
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
      if (activeAddress) void refreshObjects(activeAddress);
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
    if (!activeAddress) {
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
        sender: activeAddress,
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

  const recent = deploymentsFor(records, projectId, network);
  const fieldClass = 'h-10 w-full min-w-0 rounded-xl border px-3 text-[13px] outline-none transition-colors focus:border-[var(--color-accent)]';
  const fieldStyle = { background: 'var(--color-canvas)', color: 'var(--color-ink-strong)', borderColor: 'var(--color-hairline)' } as const;
  const mono = { fontFamily: 'var(--font-mono)' } as const;

  const callSection = (
    <Section title="Call a function" hint={loadedId ? shortAddress(loadedId) : 'Load a package'} icon="bolt">
      <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void loadPackage(draft); }}>
        <input
          aria-label="Package id"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Package id 0x…"
          className={fieldClass}
          style={{ ...fieldStyle, ...mono }}
        />
        <button type="submit" disabled={loading} className="h-10 shrink-0 rounded-xl px-3.5 text-[13px] font-semibold disabled:opacity-50" style={{ background: 'var(--color-ink-strong)', color: 'var(--color-canvas)' }}>
          {loading ? 'Reading…' : 'Load'}
        </button>
      </form>
      {recent.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {recent.slice(0, 4).map((record) => (
            <button
              key={record.packageId}
              type="button"
              onClick={() => { setDraft(record.packageId); void loadPackage(record.packageId); }}
              className="inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] transition-colors hover:bg-[var(--color-surface-2)]"
              style={{ borderColor: 'var(--color-hairline)', color: 'var(--color-accent-soft)', ...mono }}
              title={record.packageId}
            >
              {shortAddress(record.packageId)}
              {record.upgradeCapId && <Badge tone="ok">cap</Badge>}
            </button>
          ))}
        </div>
      )}
      {!selectedModule && !error && (
        <p className="mt-3 rounded-xl border border-dashed px-3 py-4 text-center text-[12.5px]" style={{ borderColor: 'var(--color-hairline)', color: 'var(--color-ink-subtle)' }}>
          Deploy a build or paste a package id to list its modules and functions.
        </p>
      )}
      {selectedModule && selected && (
        <div className="mt-3 flex flex-col gap-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex min-w-0 flex-col gap-1 text-[11.5px] font-medium uppercase tracking-wider" style={{ color: 'var(--color-ink-subtle)' }}>
              Module
              <select aria-label="Module" value={selected.module} onChange={(event) => { setModuleName(event.target.value); setFunctionName(''); setValues([]); }} className={fieldClass} style={{ ...fieldStyle, ...mono }}>
                {modules.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-[11.5px] font-medium uppercase tracking-wider" style={{ color: 'var(--color-ink-subtle)' }}>
              Function
              <select aria-label="Function" value={selected.name} onChange={(event) => { setFunctionName(event.target.value); setValues([]); }} className={fieldClass} style={{ ...fieldStyle, ...mono }}>
                {selectedModule.functions.map((item) => (
                  <option key={item.name} value={item.name}>{item.name}{item.isEntry ? ' · entry' : ''}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={selected.visibility === 'private' ? 'muted' : 'accent'}>{selected.visibility}</Badge>
            {selected.isEntry && <Badge tone="accent">entry</Badge>}
            <code className="min-w-0 break-all rounded-lg px-2 py-1 text-[11.5px]" style={{ background: 'var(--color-surface-2)', color: 'var(--color-ink)', ...mono }}>{signature(selected)}</code>
          </div>
          {selected.typeParameterCount > 0 && (
            <input aria-label="Type arguments" value={typeArguments} onChange={(event) => setTypeArguments(event.target.value)} placeholder="0x2::sui::SUI" className={fieldClass} style={{ ...fieldStyle, ...mono }} />
          )}
          {parameters.map((parameter, index) => parameter.txContext ? null : (
            <label key={`${parameter.label}-${index}`} className="flex min-w-0 flex-col gap-1">
              <span className="flex min-w-0 items-center gap-2 text-[12px]" style={{ color: 'var(--color-ink)' }}>
                <span className="truncate font-medium">{parameter.label}</span>
                <Badge tone="type">{describeType(parameter.type)}</Badge>
              </span>
              <input
                aria-label={describeType(parameter.type)}
                value={values[index] ?? ''}
                placeholder={placeholderFor(parameter.kind)}
                onChange={(event) => {
                  const next = [...values];
                  next[index] = event.target.value;
                  setValues(next);
                }}
                className={fieldClass}
                style={{ ...fieldStyle, ...mono }}
              />
            </label>
          ))}
          <div className="flex gap-2">
            <button type="button" disabled={calling || selected.visibility === 'private'} title={selected.visibility === 'private' ? 'A signed call needs a public or entry function.' : 'Sign and execute'} onClick={() => { void run('call'); }} className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl text-[13px] font-semibold disabled:opacity-40" style={{ background: 'linear-gradient(180deg, var(--color-accent), color-mix(in srgb, var(--color-accent) 78%, black))', color: 'var(--color-accent-ink)', boxShadow: '0 6px 18px color-mix(in srgb, var(--color-accent) 35%, transparent)' }}>
              {calling && <span className="spinner" aria-hidden="true" />}
              {calling ? 'Running…' : 'Call'}
            </button>
            <button type="button" disabled={calling} title="Read-only dev inspect" onClick={() => { void run('inspect'); }} className="h-10 flex-1 rounded-xl border text-[13px] font-semibold disabled:opacity-40" style={{ background: 'var(--color-surface-2)', borderColor: 'var(--color-hairline)', color: 'var(--color-ink-strong)' }}>
              Dev inspect
            </button>
          </div>
        </div>
      )}
      {error && <p className="mt-3 rounded-xl px-3 py-2 text-[12.5px]" style={{ background: 'color-mix(in srgb, var(--color-danger) 14%, transparent)', color: 'var(--color-danger)' }}>{error}</p>}
      {result && <div className="mt-3"><ResultView network={network} result={result} /></div>}
    </Section>
  );

  const objectsSection = (
    <Section
      title="Owned objects"
      hint={activeAddress ? `${objects.length}` : 'No account'}
      icon="cube"
      action={activeAddress ? <button type="button" className="h-7 rounded-full px-2.5 text-[12px] transition-colors hover:bg-[var(--color-surface-2)]" style={{ color: 'var(--color-accent-soft)' }} onClick={() => { void refreshObjects(activeAddress ?? ''); }}>Refresh</button> : undefined}
    >
      {!activeAddress && <p style={{ color: 'var(--color-ink-subtle)' }}>Connect an account to list its objects.</p>}
      {objectsError && <p style={{ color: 'var(--color-danger)' }}>{objectsError}</p>}
      {activeAddress && objects.length === 0 && !objectsError && <p style={{ color: 'var(--color-ink-subtle)' }}>No objects yet. Deploy or call a function to create some.</p>}
      <ul className="flex max-h-72 flex-col gap-1.5 overflow-y-auto">
        {objects.map((object) => (
          <li key={object.objectId} className="rounded-xl border px-3 py-2" style={{ borderColor: 'var(--color-hairline)', background: 'var(--color-surface-2)' }}>
            <div className="flex items-center justify-between gap-2">
              <a className="truncate text-[12.5px] underline-offset-2 hover:underline" style={{ color: 'var(--color-accent-soft)', ...mono }} href={explorerObjectUrl(network, object.objectId)} target="_blank" rel="noreferrer">{shortAddress(object.objectId)}</a>
              <Badge tone="type">{object.type.split('::').pop()?.split('<')[0] ?? 'object'}</Badge>
            </div>
            <span className="mt-1 block truncate text-[11px]" style={{ color: 'var(--color-ink-subtle)', ...mono }} title={object.type}>{object.type}</span>
          </li>
        ))}
      </ul>
    </Section>
  );

  const upgradeSection = (
    <Section title="UpgradeCap" hint={saved?.upgradeCapId ? 'Saved' : 'Not saved'} icon="key" defaultOpen={Boolean(saved?.upgradeCapId)}>
      <p style={{ color: 'var(--color-ink-subtle)' }}>
        {saved?.upgradeCapId ? <>UpgradeCap <span style={mono}>{shortAddress(saved.upgradeCapId)}</span> is saved for this package.</> : 'Paste an UpgradeCap id to upgrade a package you published before.'}
      </p>
      <input aria-label="UpgradeCap id" value={capDraft} onChange={(event) => setCapDraft(event.target.value)} placeholder={saved?.upgradeCapId ?? '0x…'} className={`${fieldClass} mt-2`} style={{ ...fieldStyle, ...mono }} />
      <button type="button" disabled={calling || !loadedId} title="Build an upgrade and publish it with the saved cap" onClick={() => { void upgrade(); }} className="mt-2 h-10 w-full rounded-xl text-[13px] font-semibold disabled:opacity-40" style={{ background: 'var(--color-ink-strong)', color: 'var(--color-canvas)' }}>
        Upgrade package
      </button>
    </Section>
  );

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden text-[13px] md:rounded-[18px]" style={{ color: 'var(--color-ink)' }}>
      <div className="flex shrink-0 items-center gap-2 border-b px-4 py-3" style={{ borderColor: 'var(--color-hairline)' }}>
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl" style={{ background: 'color-mix(in srgb, var(--color-accent) 18%, transparent)', color: 'var(--color-accent-soft)' }}>
          <Icon name="bolt" />
        </span>
        <div className="min-w-0">
          <p className="text-[14px] font-semibold leading-tight" style={{ color: 'var(--color-ink-strong)' }}>Interact</p>
          <p className="truncate text-[11.5px]" style={{ color: 'var(--color-ink-subtle)' }}>{loadedId ? <span style={mono}>{shortAddress(loadedId)}</span> : 'Call, inspect and upgrade packages'}</p>
        </div>
        <span className="ml-auto inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border px-2 text-[11px] font-semibold capitalize" style={{ borderColor: 'var(--color-hairline)', color: network === 'mainnet' ? '#F5B26B' : '#7EE0B5' }}>
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'currentColor' }} />
          {network}
        </span>
        {canExpand && onToggleExpand && (
          <button type="button" aria-label={expanded ? 'Shrink interact panel' : 'Expand interact panel'} title={expanded ? 'Shrink' : 'Expand wider'} aria-pressed={expanded} onClick={onToggleExpand} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--color-surface-2)]" style={{ color: 'var(--color-ink-subtle)' }}>
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
              {expanded
                ? <path d="M9.5 2.5v4h4M6.5 13.5v-4h-4M9.5 6.5l4.5-4.5M6.5 9.5 2 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                : <path d="M10 2h4v4M6 14H2v-4M14 2 9 7M2 14l5-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />}
            </svg>
          </button>
        )}
        <button type="button" aria-label="Hide interact" title="Slide closed" onClick={onClose} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--color-surface-2)] md:h-8 md:w-8" style={{ color: 'var(--color-ink-subtle)' }}>
          <svg width="14" height="14" viewBox="0 0 12 12" aria-hidden="true"><path d="M4 2.2 L8 6 L4 9.8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </div>
      <div className={`interact-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-3 ${wide ? 'grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] content-start gap-3' : 'flex flex-col gap-3'}`}>
        {wide ? (
          <>
            <div className="flex min-w-0 flex-col gap-3">{callSection}</div>
            <div className="flex min-w-0 flex-col gap-3">{objectsSection}{upgradeSection}</div>
          </>
        ) : (
          <>
            {callSection}
            {objectsSection}
            {upgradeSection}
          </>
        )}
      </div>
    </div>
  );
}

type IconName = 'bolt' | 'cube' | 'key';

function Icon({ name }: { name: IconName }) {
  const paths: Record<IconName, string> = {
    bolt: 'M9 1.5 3.5 9h4L7 14.5 12.5 7h-4z',
    cube: 'M8 1.8 13.5 5v6L8 14.2 2.5 11V5zM2.5 5 8 8.2 13.5 5M8 8.2v6',
    key: 'M10.5 2.5a3 3 0 1 1-2.6 4.5L3 12v1.5h2V12h1.5v-1.5H8l.9-.9a3 3 0 0 1 1.6-7.1z',
  };
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path d={paths[name]} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function Section({ title, hint, icon, action, defaultOpen = true, children }: { title: string; hint?: string; icon: IconName; action?: ReactNode; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="min-w-0 rounded-2xl border" style={{ borderColor: 'var(--color-hairline)', background: 'color-mix(in srgb, var(--color-canvas) 55%, transparent)' }}>
      <div className="flex items-center gap-2 px-3 py-2.5">
        <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <span style={{ color: 'var(--color-accent-soft)' }}><Icon name={icon} /></span>
          <span className="truncate text-[12px] font-semibold uppercase tracking-wider" style={{ color: 'var(--color-ink-strong)' }}>{title}</span>
          {hint && <span className="truncate text-[11.5px]" style={{ color: 'var(--color-ink-subtle)' }}>{hint}</span>}
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" className="ml-auto shrink-0 transition-transform" style={{ transform: open ? 'rotate(90deg)' : undefined, color: 'var(--color-ink-subtle)' }}><path d="M4 2.2 L8 6 L4 9.8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        {action}
      </div>
      {open && <div className="border-t px-3 pb-3 pt-3" style={{ borderColor: 'var(--color-hairline)' }}>{children}</div>}
    </section>
  );
}

function Badge({ tone, children }: { tone: 'accent' | 'type' | 'ok' | 'muted'; children: ReactNode }) {
  const styles: Record<typeof tone, CSSProperties> = {
    accent: { background: 'color-mix(in srgb, var(--color-accent) 20%, transparent)', color: 'var(--color-accent-soft)' },
    type: { background: 'var(--color-surface-2)', color: 'var(--color-ink)', fontFamily: 'var(--font-mono)' },
    ok: { background: 'rgb(52 211 153 / 0.16)', color: '#6EE7B7' },
    muted: { background: 'var(--color-surface-2)', color: 'var(--color-ink-subtle)' },
  };
  return <span className="inline-flex h-5 max-w-full shrink-0 items-center truncate rounded-md px-1.5 text-[10.5px] font-semibold" style={styles[tone]}>{children}</span>;
}

function signature(fn: MoveFunctionView): string {
  const args = callParameters(fn).filter((item) => !item.txContext).map((item) => describeType(item.type)).join(', ');
  const returns = fn.returns.map(describeType).join(', ');
  return `${fn.visibility}${fn.isEntry ? ' entry' : ''} (${args})${returns ? `: ${returns}` : ''}`;
}

function ResultView({ network, result }: { network: NetworkName; result: ExecutionView }) {
  return (
    <div className="rounded-xl border p-3 text-[12.5px]" style={{ borderColor: result.ok ? 'rgb(52 211 153 / 0.35)' : 'color-mix(in srgb, var(--color-danger) 40%, transparent)', background: 'var(--color-surface-2)' }}>
      <p className="font-semibold" style={{ color: result.ok ? '#6EE7B7' : 'var(--color-danger)' }}>{result.ok ? 'Succeeded' : result.error}</p>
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
