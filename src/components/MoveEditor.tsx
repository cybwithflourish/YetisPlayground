// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useEffect, useLayoutEffect, useState } from 'react';
import Editor, { type Monaco, type OnMount } from '@monaco-editor/react';
import { registerMove } from '@/lib/move-language';
import type { MoveDiagnostic } from '@/lib/move-diagnostics';

type EditorInstance = Parameters<OnMount>[0];

function pageIsDark() {
  return getComputedStyle(document.documentElement).colorScheme.includes('dark');
}

function paintEditorTheme(monaco: Monaco) {
  monaco.editor.defineTheme('yeti-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [],
    colors: { 'editor.background': '#16161A' },
  });
  monaco.editor.defineTheme('yeti-light', {
    base: 'vs',
    inherit: true,
    rules: [],
    colors: { 'editor.background': '#F7F7F4' },
  });
  const name = pageIsDark() ? 'yeti-dark' : 'yeti-light';
  monaco.editor.setTheme(name);
  return name;
}

function prepareEditor(monaco: Monaco) {
  registerMove(monaco);
  paintEditorTheme(monaco);
}

interface MoveEditorProps {
  path: string;
  value: string;
  onChange: (value: string | undefined) => void;
  diagnostics: MoveDiagnostic[];
  reveal: { file: string; line: number; column: number; id: number } | null;
}

export default function MoveEditor({ path, value, onChange, diagnostics, reveal }: MoveEditorProps) {
  const [api, setApi] = useState<{ monaco: Monaco; editor: EditorInstance } | null>(null);
  const [dark, setDark] = useState(false);

  useLayoutEffect(() => {
    const read = () => setDark(pageIsDark());
    read();
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', read);
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      media.removeEventListener('change', read);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!api) return;
    const apply = () => paintEditorTheme(api.monaco);
    apply();
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', apply);
    const observer = new MutationObserver(apply);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      media.removeEventListener('change', apply);
      observer.disconnect();
    };
  }, [api]);

  useEffect(() => {
    if (!api) return;
    const byFile = new Map<string, MoveDiagnostic[]>();
    for (const item of diagnostics) {
      if (!item.file || !item.line) continue;
      const list = byFile.get(item.file) ?? [];
      list.push(item);
      byFile.set(item.file, list);
    }
    for (const model of api.monaco.editor.getModels()) {
      const file = model.uri.path.replace(/^\//, '');
      const markers = (byFile.get(file) ?? []).map((item) => ({
        severity: item.severity === 'warning' ? api.monaco.MarkerSeverity.Warning : api.monaco.MarkerSeverity.Error,
        message: `${item.code}: ${item.message}`,
        startLineNumber: item.line ?? 1,
        startColumn: item.column ?? 1,
        endLineNumber: item.line ?? 1,
        endColumn: (item.column ?? 1) + 1,
      }));
      api.monaco.editor.setModelMarkers(model, 'move', markers);
    }
  }, [api, diagnostics, path]);

  useEffect(() => {
    if (!api) return;
    const format = (event: Event) => {
      const file = (event as CustomEvent<string>).detail;
      if (file !== path || !path.endsWith('.move')) return;
      void api.editor.getAction('editor.action.formatDocument')?.run();
    };
    window.addEventListener('yeti-format-move', format);
    return () => window.removeEventListener('yeti-format-move', format);
  }, [api, path]);

  useEffect(() => {
    if (!api || !reveal || reveal.file !== path) return;
    api.editor.revealLineInCenter(reveal.line);
    api.editor.setPosition({ lineNumber: reveal.line, column: reveal.column });
    api.editor.focus();
  }, [api, path, reveal]);

  useEffect(() => {
    if (!api) return;
    const layout = () => api.editor.layout();
    layout();
    let second = 0;
    const frame = window.requestAnimationFrame(() => {
      layout();
      second = window.requestAnimationFrame(layout);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      window.cancelAnimationFrame(second);
    };
  }, [api, path]);

  return (
    <Editor
      height="100%"
      path={path}
      language="move"
      beforeMount={prepareEditor}
      onMount={(editor, monaco) => {
        paintEditorTheme(monaco);
        setApi({ editor, monaco });
      }}
      value={value}
      onChange={onChange}
      keepCurrentModel
      theme={dark ? 'yeti-dark' : 'yeti-light'}
      options={{
        minimap: { enabled: false },
        fontSize: 13,
        fontFamily: 'var(--font-mono), ui-monospace, SFMono-Regular, Menlo, monospace',
        wordWrap: 'on',
        automaticLayout: true,
        padding: { top: 16, bottom: 16 },
        scrollBeyondLastLine: false,
        renderLineHighlight: 'line',
        overviewRulerLanes: 0,
        hideCursorInOverviewRuler: true,
        scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
      }}
    />
  );
}
