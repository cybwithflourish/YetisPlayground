// SPDX-License-Identifier: GPL-3.0-only

import type { Monaco } from '@monaco-editor/react';

let registered = false;

export function registerMove(monaco: Monaco) {
  if (registered || monaco.languages.getLanguages().some((language: { id: string }) => language.id === 'move')) {
    registered = true;
    return;
  }
  registered = true;
  monaco.languages.register({ id: 'move' });
  monaco.languages.setLanguageConfiguration('move', {
    comments: { lineComment: '//' },
    brackets: [
      ['{', '}'],
      ['[', ']'],
      ['(', ')'],
    ],
    autoClosingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '(', close: ')' },
      { open: '"', close: '"' },
    ],
  });
  monaco.languages.setMonarchTokensProvider('move', {
    keywords: [
      'module', 'script', 'fun', 'public', 'struct', 'enum', 'use', 'const', 'let', 'if', 'else',
      'while', 'loop', 'return', 'abort', 'break', 'continue', 'native', 'friend', 'entry',
      'has', 'copy', 'drop', 'store', 'key', 'mut', 'acquires', 'as', 'phantom', 'match',
      'spec', 'macro', 'package', 'true', 'false', 'move',
    ],
    typeKeywords: ['address', 'bool', 'u8', 'u16', 'u32', 'u64', 'u128', 'u256', 'vector', 'signer'],
    operators: ['=', '>', '<', '!', '?', ':', '==', '<=', '>=', '!=', '&&', '||', '+', '-', '*', '/', '&', '|', '^', '%', '::', '..'],
    symbols: /[=><!~?:&|+\-*/^%.]+/,
    tokenizer: {
      root: [
        [/#[ \t]*\[[^\]]*\]/, 'keyword'],
        [/\/\/.*$/, 'comment'],
        [/"([^"\\]|\\.)*$/, 'string.invalid'],
        [/"/, 'string', '@string'],
        [/0x[0-9a-fA-F]+/, 'number'],
        [/\d+/, 'number'],
        [/[A-Za-z_]\w*/, {
          cases: {
            '@typeKeywords': 'type',
            '@keywords': 'keyword',
            '@default': 'identifier',
          },
        }],
        [/[{}()[\]]/, '@brackets'],
        [/@symbols/, { cases: { '@operators': 'operator', '@default': '' } }],
      ],
      string: [
        [/[^\\"]+/, 'string'],
        [/\\./, 'string.escape'],
        [/"/, 'string', '@pop'],
      ],
    },
  });
}
