// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useEffect, useLayoutEffect, useState } from 'react';
import Editor, { type Monaco, type OnMount } from '@monaco-editor/react';
import EditorWatermark, { EDITOR_SURFACE, editorThemeColors } from '@/components/EditorWatermark';
import { editorLanguage } from '@/lib/fullstack';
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
    colors: editorThemeColors(true),
  });
  monaco.editor.defineTheme('yeti-light', {
    base: 'vs',
    inherit: true,
    rules: [],
    colors: editorThemeColors(false),
  });
  const name = pageIsDark() ? 'yeti-dark' : 'yeti-light';
  monaco.editor.setTheme(name);
  return name;
}

interface TsDefaults {
  setDiagnosticsOptions?: (options: { noSemanticValidation: boolean; noSyntaxValidation: boolean }) => void;
  setCompilerOptions?: (options: Record<string, unknown>) => void;
}

/** Frontend, API and test files get TypeScript colouring and syntax checks. Imports resolve in the browser runtime, not here. */
export function prepareTypeScript(monaco: Monaco) {
  const holder = monaco as unknown as { typescript?: { typescriptDefaults?: TsDefaults }; languages: { typescript?: { typescriptDefaults?: TsDefaults } } };
  const defaults = holder.typescript?.typescriptDefaults ?? holder.languages.typescript?.typescriptDefaults;
  defaults?.setDiagnosticsOptions?.({ noSemanticValidation: true, noSyntaxValidation: false });
  defaults?.setCompilerOptions?.({ jsx: 4, target: 99, module: 99, allowNonTsExtensions: true, allowJs: true });
}

function prepareEditor(monaco: Monaco) {
  registerMove(monaco);
  prepareTypeScript(monaco);
  paintEditorTheme(monaco);
}

/** The minimap shows on tablets and desktops, not on phones. */
export function useMinimap() {
  const [show, setShow] = useState(false);
  useLayoutEffect(() => {
    const media = window.matchMedia('(min-width: 768px)');
    const apply = () => setShow(media.matches);
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, []);
  return show;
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
  const minimap = useMinimap();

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

  // keepCurrentModel keeps one Monaco model per path. When an editor mounts (or switches path) onto a model
  // that was edited earlier, @monaco-editor/react reuses that model as is and ignores the value prop.
  // Writes from outside the editor (checkpoints, solutions, git pulls) must still show up, so sync here.
  useEffect(() => {
    if (!api) return;
    const model = api.editor.getModel();
    if (!model || model.uri.path.replace(/^\//, '') !== path || model.getValue() === value) return;
    api.editor.executeEdits('yp-sync', [{ range: model.getFullModelRange(), text: value, forceMoveMarkers: true }]);
    api.editor.pushUndoStop();
  }, [api, path, value]);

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
    <div className="relative h-full w-full" style={{ background: dark ? EDITOR_SURFACE.dark : EDITOR_SURFACE.light }}>
    <EditorWatermark dark={dark} />
    <div className="relative z-[1] h-full w-full">
    <Editor
      height="100%"
      path={path}
      language={editorLanguage(path)}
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
        minimap: { enabled: minimap, renderCharacters: false, maxColumn: 80, showSlider: 'always' },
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
    </div>
    </div>
  );
}
