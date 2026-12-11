// SPDX-License-Identifier: GPL-3.0-only

import type { Monaco } from '@monaco-editor/react';
import type { editor, Position } from 'monaco-editor';
import { formatMove } from './move-format';
import { MOVE_KEYWORDS, MOVE_PATHS, MOVE_SNIPPETS, MOVE_TYPES } from './move-snippets';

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
    keywords: [...MOVE_KEYWORDS],
    typeKeywords: [...MOVE_TYPES],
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
  monaco.languages.registerCompletionItemProvider('move', {
    triggerCharacters: [':', '.', ' '],
    provideCompletionItems(model: editor.ITextModel, position: Position) {
      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };
      const keywords = MOVE_KEYWORDS.map((label) => ({
        label,
        kind: monaco.languages.CompletionItemKind.Keyword,
        insertText: label,
        range,
      }));
      const types = MOVE_TYPES.map((label) => ({
        label,
        kind: monaco.languages.CompletionItemKind.Class,
        insertText: label,
        range,
      }));
      const paths = MOVE_PATHS.map((label) => ({
        label,
        kind: monaco.languages.CompletionItemKind.Function,
        insertText: label,
        range,
      }));
      const snippets = MOVE_SNIPPETS.map((snippet) => ({
        label: snippet.label,
        kind: monaco.languages.CompletionItemKind.Snippet,
        insertText: snippet.insertText,
        insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
        detail: snippet.detail,
        range,
      }));
      return { suggestions: [...snippets, ...paths, ...types, ...keywords] };
    },
  });
  monaco.languages.registerDocumentFormattingEditProvider('move', {
    provideDocumentFormattingEdits(model: editor.ITextModel) {
      if (!model.uri.path.endsWith('.move')) return [];
      return [{ range: model.getFullModelRange(), text: formatMove(model.getValue()) }];
    },
  });
}
