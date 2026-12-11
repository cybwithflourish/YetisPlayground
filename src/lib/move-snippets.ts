// SPDX-License-Identifier: GPL-3.0-only

export const MOVE_KEYWORDS = [
  'module', 'script', 'fun', 'public', 'struct', 'enum', 'use', 'const', 'let', 'if', 'else',
  'while', 'loop', 'return', 'abort', 'break', 'continue', 'native', 'friend', 'entry',
  'has', 'copy', 'drop', 'store', 'key', 'mut', 'acquires', 'as', 'phantom', 'match',
  'spec', 'macro', 'package', 'true', 'false', 'move',
] as const;

export const MOVE_TYPES = ['address', 'bool', 'u8', 'u16', 'u32', 'u64', 'u128', 'u256', 'vector', 'signer'] as const;

export interface MoveSnippet {
  label: string;
  insertText: string;
  detail: string;
}

export const MOVE_SNIPPETS: MoveSnippet[] = [
  {
    label: 'module',
    detail: 'Move module',
    insertText: 'module ${1:package}::${2:name} {\n    $0\n}',
  },
  {
    label: 'public fun',
    detail: 'Public function',
    insertText: 'public fun ${1:name}(${2:arg}: ${3:u64}): ${4:u64} {\n    $0\n}',
  },
  {
    label: 'entry fun',
    detail: 'Entry function',
    insertText: 'public entry fun ${1:name}(${2:ctx}: &mut TxContext) {\n    $0\n}',
  },
  {
    label: 'struct',
    detail: 'Object struct',
    insertText: 'public struct ${1:Name} has key, store {\n    id: UID,\n    $0\n}',
  },
  {
    label: 'test',
    detail: 'Unit test',
    insertText: '#[test]\nfun ${1:name}() {\n    $0\n}',
  },
  {
    label: 'init',
    detail: 'Package initializer',
    insertText: 'fun init(ctx: &mut TxContext) {\n    $0\n}',
  },
];

export const MOVE_PATHS = [
  'sui::tx_context::TxContext',
  'sui::tx_context::sender',
  'sui::object::new',
  'sui::object::id',
  'sui::transfer::transfer',
  'sui::transfer::public_transfer',
  'sui::transfer::share_object',
  'sui::transfer::public_share_object',
  'sui::transfer::freeze_object',
  'sui::coin::mint',
  'sui::coin::create_currency',
  'sui::balance::Balance',
  'sui::event::emit',
  'sui::clock::Clock',
  'std::option::none',
  'std::option::some',
  'std::string::utf8',
  'std::vector::empty',
] as const;
