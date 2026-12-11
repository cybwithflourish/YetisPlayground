// SPDX-License-Identifier: GPL-3.0-only

import { Transaction, type TransactionObjectArgument, type TransactionResult } from '@mysten/sui/transactions';
import { formatMist } from './faucet';
import { packageIdFromEffects, type ChangedObjectLike } from './deploy';

export type MoveType =
  | { kind: 'primitive'; name: string }
  | { kind: 'vector'; of: MoveType }
  | { kind: 'struct'; typeName: string; typeArguments: MoveType[] }
  | { kind: 'ref'; mutable: boolean; of: MoveType }
  | { kind: 'typeParam'; index: number }
  | { kind: 'unknown'; raw: string };

export type Visibility = 'public' | 'private' | 'friend' | 'unknown';

export interface MoveFunctionView {
  module: string;
  name: string;
  visibility: Visibility;
  isEntry: boolean;
  typeParameterCount: number;
  parameters: MoveType[];
  returns: MoveType[];
}

export interface MoveModuleView {
  name: string;
  functions: MoveFunctionView[];
}

export type ArgKind = 'bool' | 'u8' | 'u16' | 'u32' | 'u64' | 'u128' | 'u256' | 'address' | 'string' | 'vector-u8' | 'object';

export interface CallParameter {
  type: MoveType;
  label: string;
  kind: ArgKind;
  txContext: boolean;
}

export interface ExecutionView {
  ok: boolean;
  error?: string;
  digest?: string;
  gas?: string;
  events: { type: string; json: string }[];
  created: { objectId: string; type?: string }[];
  packageId?: string;
  upgradeCapId?: string;
  returns: string[];
}

const PRIMITIVES: Record<number, string> = {
  1: 'address',
  2: 'bool',
  3: 'u8',
  4: 'u16',
  5: 'u32',
  6: 'u64',
  7: 'u128',
  8: 'u256',
};

export function packageModules(pkg: { modules?: unknown[] } | null | undefined): MoveModuleView[] {
  const modules = (pkg?.modules ?? []).flatMap((mod) => {
    if (!mod || typeof mod !== 'object') return [];
    const record = mod as { name?: unknown; functions?: unknown[] };
    if (typeof record.name !== 'string' || !record.name) return [];
    const functions = (record.functions ?? []).flatMap((fn) => {
      if (!fn || typeof fn !== 'object') return [];
      const item = fn as {
        name?: unknown;
        visibility?: unknown;
        isEntry?: unknown;
        typeParameters?: unknown[];
        parameters?: unknown[];
        returns?: unknown[];
      };
      if (typeof item.name !== 'string' || !item.name) return [];
      return [{
        module: record.name as string,
        name: item.name,
        visibility: visibilityOf(item.visibility),
        isEntry: Boolean(item.isEntry),
        typeParameterCount: Array.isArray(item.typeParameters) ? item.typeParameters.length : 0,
        parameters: (item.parameters ?? []).map(parseSignature),
        returns: (item.returns ?? []).map(parseSignature),
      } satisfies MoveFunctionView];
    });
    functions.sort((a, b) => Number(b.isEntry) - Number(a.isEntry) || a.name.localeCompare(b.name));
    return [{ name: record.name, functions }];
  });
  modules.sort((a, b) => a.name.localeCompare(b.name));
  return modules;
}

export function callParameters(fn: MoveFunctionView): CallParameter[] {
  return fn.parameters.map((type, index) => {
    const txContext = isTxContext(type);
    return {
      type,
      label: txContext ? 'TxContext' : `arg${index}`,
      kind: argKind(type),
      txContext,
    };
  });
}

export function isTxContext(type: MoveType): boolean {
  const name = structName(type);
  return Boolean(name && (name.endsWith('::tx_context::TxContext') || name === 'TxContext'));
}

export function argKind(type: MoveType): ArgKind {
  const inner = type.kind === 'ref' ? type.of : type;
  if (inner.kind === 'primitive') {
    if (inner.name === 'bool') return 'bool';
    if (inner.name === 'address') return 'address';
    if (inner.name === 'u8' || inner.name === 'u16' || inner.name === 'u32' || inner.name === 'u64' || inner.name === 'u128' || inner.name === 'u256') {
      return inner.name;
    }
  }
  if (inner.kind === 'vector' && inner.of.kind === 'primitive' && inner.of.name === 'u8') return 'vector-u8';
  if (inner.kind === 'struct' && /::(string::String|ascii::String)$/.test(inner.typeName)) return 'string';
  return 'object';
}

export function describeType(type: MoveType): string {
  if (type.kind === 'ref') return `${type.mutable ? '&mut ' : '&'}${describeType(type.of)}`;
  if (type.kind === 'vector') return `vector<${describeType(type.of)}>`;
  if (type.kind === 'struct') {
    if (type.typeArguments.length === 0) return type.typeName;
    return `${type.typeName}<${type.typeArguments.map(describeType).join(', ')}>`;
  }
  if (type.kind === 'typeParam') return `T${type.index}`;
  if (type.kind === 'primitive') return type.name;
  return type.raw;
}

export function placeholderFor(kind: ArgKind): string {
  if (kind === 'bool') return 'true';
  if (kind === 'address') return '0x…';
  if (kind === 'string') return 'hello';
  if (kind === 'vector-u8') return 'hello or [1, 2, 3]';
  if (kind === 'object') return '0x object id';
  return '0';
}

export interface MoveCallInput {
  packageId: string;
  module: string;
  functionName: string;
  sender: string;
  typeArguments: string[];
  parameters: CallParameter[];
  values: string[];
}

export function buildMoveCall(input: MoveCallInput): Transaction {
  const tx = new Transaction();
  tx.setSender(input.sender);
  const args = input.parameters.flatMap((parameter, index) => {
    if (parameter.txContext) return [];
    return [encodeArgument(tx, parameter.kind, input.values[index] ?? '')];
  });
  tx.moveCall({
    target: `${input.packageId}::${input.module}::${input.functionName}`,
    typeArguments: input.typeArguments.map((item) => item.trim()).filter(Boolean),
    arguments: args,
  });
  return tx;
}

export function buildUpgradeTransaction(input: {
  modules: string[];
  dependencies: string[];
  packageId: string;
  upgradeCapId: string;
  sender: string;
  digest: number[];
}): Transaction {
  if (input.modules.length === 0) throw new Error('The upgrade build produced no modules.');
  const tx = new Transaction();
  tx.setSender(input.sender);
  const cap = tx.object(input.upgradeCapId);
  const ticket = tx.moveCall({
    target: '0x2::package::authorize_upgrade',
    arguments: [cap, tx.pure.u8(0), tx.pure.vector('u8', input.digest)],
  });
  const receipt = tx.upgrade({
    modules: input.modules,
    dependencies: input.dependencies,
    package: input.packageId,
    ticket,
  });
  tx.moveCall({
    target: '0x2::package::commit_upgrade',
    arguments: [cap, receipt],
  });
  return tx;
}

export function upgradeCapId(objectTypes: Record<string, string> | undefined): string | undefined {
  if (!objectTypes) return undefined;
  return Object.entries(objectTypes).find(([, type]) => type.includes('::package::UpgradeCap'))?.[0];
}

export function netGasMist(gas: { computationCost?: string; storageCost?: string; storageRebate?: string } | undefined): bigint | null {
  if (!gas?.computationCost || !gas.storageCost || !gas.storageRebate) return null;
  try {
    return BigInt(gas.computationCost) + BigInt(gas.storageCost) - BigInt(gas.storageRebate);
  } catch {
    return null;
  }
}

export function readExecution(result: unknown): ExecutionView {
  const empty: ExecutionView = { ok: false, error: 'The call returned nothing.', events: [], created: [], returns: [] };
  if (!result || typeof result !== 'object') return empty;
  const root = result as {
    $kind?: string;
    Transaction?: TxBody;
    FailedTransaction?: TxBody;
    commandResults?: { returnValues?: { bcs?: Uint8Array }[] }[];
  };
  const body = root.$kind === 'FailedTransaction' ? root.FailedTransaction : root.Transaction;
  if (!body) return empty;
  const changed = body.effects?.changedObjects ?? [];
  const types = body.objectTypes;
  const gas = netGasMist(body.effects?.gasUsed);
  const returns = (root.commandResults ?? []).flatMap((command) => (
    command.returnValues ?? []).map((value) => (value.bcs ? `0x${bytesToHex(value.bcs)}` : ''))
  ).filter(Boolean);
  const view: ExecutionView = {
    ok: Boolean(body.status?.success),
    error: body.status?.success ? undefined : errorText(body.status?.error),
    digest: body.digest || body.effects?.transactionDigest,
    gas: gas === null ? undefined : `${formatMist(gas)} SUI`,
    events: (body.events ?? []).map((event) => ({
      type: event.eventType || `${event.packageId ?? ''}::${event.module ?? ''}`,
      json: event.json ? JSON.stringify(event.json) : '',
    })),
    created: changed
      .filter((object) => object.idOperation === 'Created')
      .map((object) => ({ objectId: object.objectId, type: types?.[object.objectId] })),
    packageId: packageIdFromEffects(changed),
    upgradeCapId: upgradeCapId(types),
    returns,
  };
  return view;
}

function encodeArgument(tx: Transaction, kind: ArgKind, raw: string): TransactionObjectArgument | TransactionResult {
  const value = raw.trim();
  if (!value) throw new Error('Fill in every argument before calling.');
  if (kind === 'bool') {
    if (value !== 'true' && value !== 'false') throw new Error('A bool is true or false.');
    return tx.pure.bool(value === 'true');
  }
  if (kind === 'address') return tx.pure.address(value);
  if (kind === 'string') return tx.pure.string(value);
  if (kind === 'u8') return tx.pure.u8(Number(value));
  if (kind === 'u16') return tx.pure.u16(Number(value));
  if (kind === 'u32') return tx.pure.u32(Number(value));
  if (kind === 'u64') return tx.pure.u64(value);
  if (kind === 'u128') return tx.pure.u128(value);
  if (kind === 'u256') return tx.pure.u256(value);
  if (kind === 'vector-u8') return tx.pure.vector('u8', vectorU8(value));
  if (!/^0x[0-9a-fA-F]+$/.test(value)) throw new Error('An object argument is a 0x id.');
  return tx.object(value);
}

function vectorU8(value: string): number[] {
  if (value.startsWith('[')) {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== 'number')) {
      throw new Error('A byte vector looks like [1, 2, 3].');
    }
    return parsed;
  }
  if (value.startsWith('0x')) {
    const hex = value.slice(2);
    if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) throw new Error('That hex byte vector could not be read.');
    const bytes: number[] = [];
    for (let index = 0; index < hex.length; index += 2) bytes.push(Number.parseInt(hex.slice(index, index + 2), 16));
    return bytes;
  }
  return [...new TextEncoder().encode(value)];
}

interface TxBody {
  digest?: string;
  status?: { success?: boolean; error?: unknown };
  effects?: {
    transactionDigest?: string;
    gasUsed?: { computationCost?: string; storageCost?: string; storageRebate?: string };
    changedObjects?: ChangedObjectLike[];
  };
  events?: { eventType?: string; packageId?: string; module?: string; json?: Record<string, unknown> | null }[];
  objectTypes?: Record<string, string>;
}

function errorText(error: unknown): string {
  if (!error) return 'The call failed.';
  if (typeof error === 'string') return error;
  if (typeof error === 'object' && error && 'message' in error && typeof (error as { message: unknown }).message === 'string') {
    return (error as { message: string }).message;
  }
  try {
    return JSON.stringify(error);
  } catch {
    return 'The call failed.';
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function structName(type: MoveType): string | null {
  if (type.kind === 'ref') return structName(type.of);
  if (type.kind === 'struct') return type.typeName;
  return null;
}

function visibilityOf(value: unknown): Visibility {
  if (value === 2 || value === 'public' || value === 'PUBLIC') return 'public';
  if (value === 3 || value === 'friend' || value === 'FRIEND') return 'friend';
  if (value === 1 || value === 'private' || value === 'PRIVATE') return 'private';
  if (typeof value === 'string') {
    const text = value.toLowerCase();
    if (text === 'public' || text === 'private' || text === 'friend') return text;
  }
  return 'unknown';
}

function parseSignature(value: unknown): MoveType {
  if (!value || typeof value !== 'object') return { kind: 'unknown', raw: 'unknown' };
  const signature = value as { reference?: unknown; body?: unknown; $kind?: unknown };
  const body = parseBody(signature.body ?? (signature.$kind ? signature : value));
  const reference = signature.reference;
  const mutable = reference === 2 || reference === 'mutable' || reference === 'MUTABLE';
  const immutable = reference === 1 || reference === 'immutable' || reference === 'IMMUTABLE';
  if (mutable || immutable) return { kind: 'ref', mutable, of: body };
  return body;
}

function parseBody(value: unknown): MoveType {
  if (!value || typeof value !== 'object') return { kind: 'unknown', raw: 'unknown' };
  const body = value as {
    $kind?: unknown;
    vector?: unknown;
    datatype?: { typeName?: unknown; typeParameters?: unknown[] };
    index?: unknown;
    type?: unknown;
    typeName?: unknown;
    typeParameterInstantiation?: unknown[];
    typeParameter?: unknown;
  };
  if (body.$kind === 'vector') return { kind: 'vector', of: parseBody(body.vector) };
  if (body.$kind === 'datatype') {
    return {
      kind: 'struct',
      typeName: typeof body.datatype?.typeName === 'string' ? body.datatype.typeName : 'unknown',
      typeArguments: (body.datatype?.typeParameters ?? []).map(parseBody),
    };
  }
  if (body.$kind === 'typeParameter') return { kind: 'typeParam', index: Number(body.index ?? 0) };
  if (typeof body.$kind === 'string' && body.$kind !== 'unknown') return { kind: 'primitive', name: body.$kind };
  const typeNumber = typeof body.type === 'number' ? body.type : undefined;
  const typeName = typeof body.type === 'string' ? body.type.toLowerCase() : '';
  if (typeNumber === 9 || typeName === 'vector') {
    const inner = Array.isArray(body.typeParameterInstantiation) ? body.typeParameterInstantiation[0] : undefined;
    return { kind: 'vector', of: parseBody(inner) };
  }
  if (typeNumber === 10 || typeName === 'datatype') {
    return {
      kind: 'struct',
      typeName: typeof body.typeName === 'string' ? body.typeName : 'unknown',
      typeArguments: (body.typeParameterInstantiation ?? []).map(parseBody),
    };
  }
  if (typeNumber === 11 || typeName === 'type_parameter' || typeName === 'typeparameter') {
    return { kind: 'typeParam', index: Number(body.typeParameter ?? 0) };
  }
  if (typeNumber && PRIMITIVES[typeNumber]) return { kind: 'primitive', name: PRIMITIVES[typeNumber] };
  if (['address', 'bool', 'u8', 'u16', 'u32', 'u64', 'u128', 'u256'].includes(typeName)) {
    return { kind: 'primitive', name: typeName };
  }
  return { kind: 'unknown', raw: typeName || 'unknown' };
}
