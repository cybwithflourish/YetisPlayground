// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Editor, { type Monaco, type OnMount } from '@monaco-editor/react';
import EditorWatermark, { EDITOR_SURFACE, editorThemeColors, usePageDark } from '@/components/EditorWatermark';
import { prepareTypeScript, useMinimap } from '@/components/MoveEditor';
import TopBar from '@/components/TopBar';
import { preferredSourceFile } from '@/lib/editor-layout';
import { registerMove } from '@/lib/move-language';
import { decodeShare, type SharePayload } from '@/lib/share';
import { createProjectFromFiles, flushStorage, initStorage, loadProjects, mergeProject, saveProjects } from '@/lib/storage';

const WalletBar = dynamic(() => import('@/components/WalletBar'), { ssr: false });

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
  monaco.editor.setTheme(pageIsDark() ? 'yeti-dark' : 'yeti-light');
}

function languageOf(path: string): string {
  if (path.endsWith('.move')) return 'move';
  if (path.endsWith('.toml')) return 'ini';
  if (path.endsWith('.json')) return 'json';
  if (path.endsWith('.md')) return 'markdown';
  if (/\.tsx?$/.test(path)) return 'typescript';
  if (/\.(jsx?|mjs|cjs)$/.test(path)) return 'javascript';
  if (path.endsWith('.html')) return 'html';
  if (path.endsWith('.css')) return 'css';
  return 'plaintext';
}

function countLines(text: string): number {
  if (!text) return 0;
  const lines = text.split('\n');
  return lines[lines.length - 1] === '' ? lines.length - 1 : lines.length;
}

function fileName(path: string): string {
  return path.split('/').filter(Boolean).pop() ?? path;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export default function SharePage() {
  const router = useRouter();
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [payload, setPayload] = useState<SharePayload | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('');
  const [linkNote, setLinkNote] = useState('Copy link');
  const [fileNote, setFileNote] = useState('Copy file');
  const [opening, setOpening] = useState(false);
  const [filesOpen, setFilesOpen] = useState(true);
  const [api, setApi] = useState<{ monaco: Monaco; editor: Parameters<OnMount>[0] } | null>(null);
  const timers = useRef<number[]>([]);
  const dark = usePageDark();
  const minimap = useMinimap();

  useEffect(() => {
    const token = window.location.hash.replace(/^#/, '');
    if (!token) {
      setError('This share link is empty.');
      setState('error');
      return;
    }
    void decodeShare(token).then((next) => {
      setPayload(next);
      setSelected(preferredSourceFile(Object.keys(next.files)));
      setState('ready');
    }).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'This share link could not be opened.');
      setState('error');
    });
    const list = timers.current;
    return () => { list.forEach((id) => window.clearTimeout(id)); };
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

  const flash = (set: (value: string) => void, note: string, reset: string) => {
    set(note);
    timers.current.push(window.setTimeout(() => set(reset), 1600));
  };

  const copyLink = async () => {
    flash(setLinkNote, (await copyText(window.location.href)) ? 'Copied' : 'Copy failed', 'Copy link');
  };

  const copyFile = async () => {
    if (!payload || !selected) return;
    flash(setFileNote, (await copyText(payload.files[selected] ?? '')) ? 'Copied' : 'Copy failed', 'Copy file');
  };

  const openInPlayground = async () => {
    if (!payload) return;
    setOpening(true);
    await initStorage();
    const project = createProjectFromFiles(payload.name, payload.files, { kind: 'template' });
    if (payload.folders.length) project.folders = payload.folders;
    saveProjects(mergeProject(loadProjects(), project));
    await flushStorage();
    router.push(`/p/${project.id}`);
  };

  const paths = useMemo(() => (payload ? Object.keys(payload.files).sort((a, b) => a.localeCompare(b)) : []), [payload]);
  const groups = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const path of paths) {
      const parts = path.split('/');
      const folder = parts.length > 1 ? parts.slice(0, -1).join('/') : '';
      map.set(folder, [...(map.get(folder) ?? []), path]);
    }
    return [...map.entries()].sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)));
  }, [paths]);
  const totalLines = useMemo(() => (payload ? Object.values(payload.files).reduce((sum, text) => sum + countLines(text), 0) : 0), [payload]);
  const current = payload && selected ? payload.files[selected] ?? '' : '';

  const pill = 'inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium';
  const pillStyle = { borderColor: 'var(--color-hairline)', background: 'var(--color-surface-2)', color: 'var(--color-ink-subtle)' };

  return (
    <div className="flex h-dvh flex-col overflow-hidden pb-3" style={{ color: 'var(--color-ink)' }}>
      <TopBar>
        <WalletBar />
      </TopBar>

      {state !== 'ready' || !payload ? (
        <main className="flex min-h-0 flex-1 items-center justify-center px-4">
          <div className="glass w-full max-w-md rounded-[22px] p-6 text-center sm:p-8">
            {state === 'loading' ? (
              <p className="inline-flex items-center gap-2 text-[14px]" style={{ color: 'var(--color-ink-subtle)' }}>
                <span className="spinner" aria-hidden="true" /> Opening shared package…
              </p>
            ) : (
              <>
                <span className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-2xl" style={{ background: 'var(--color-surface-2)', color: 'var(--color-danger)' }}>
                  <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M8.6 3.4 2.2 15a1.6 1.6 0 0 0 1.4 2.4h12.8a1.6 1.6 0 0 0 1.4-2.4L11.4 3.4a1.6 1.6 0 0 0-2.8 0zM10 8v3.4M10 14h.01" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </span>
                <h1 className="display mt-4 text-[28px]">Can&apos;t open this link</h1>
                <p className="mt-3 text-[14px] leading-relaxed" style={{ color: 'var(--color-ink-subtle)' }}>{error}</p>
                <p className="mt-1 text-[13px]" style={{ color: 'var(--color-ink-subtle)' }}>Ask for the full link, including everything after the #.</p>
                <Link href="/" className="mt-6 inline-flex h-10 items-center rounded-full px-4 text-[13px] font-semibold no-underline" style={{ background: 'var(--color-accent)', color: 'var(--color-accent-ink)' }}>
                  Back to the playground
                </Link>
              </>
            )}
          </div>
        </main>
      ) : (
        <>
          <header className="glass mx-3 mt-3 flex flex-col gap-3 rounded-[20px] px-4 py-3 sm:mx-4 md:flex-row md:items-center md:gap-4">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ background: 'color-mix(in srgb, var(--color-accent) 18%, transparent)', color: 'var(--color-accent-soft)' }}>
                <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M11 3h4a2 2 0 0 1 2 2v4l-7.6 7.6a1.8 1.8 0 0 1-2.5 0l-3.5-3.5a1.8 1.8 0 0 1 0-2.5L11 3zM13.5 7h.01" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </span>
              <div className="min-w-0">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <h1 className="min-w-0 truncate text-[17px] font-semibold" style={{ color: 'var(--color-ink-strong)' }}>{payload.name}</h1>
                  <span className={pill} style={{ ...pillStyle, color: 'var(--color-accent-soft)' }}>Shared package</span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span className={pill} style={pillStyle}>{paths.length} file{paths.length === 1 ? '' : 's'}</span>
                  <span className={pill} style={pillStyle}>{totalLines} line{totalLines === 1 ? '' : 's'}</span>
                  <span className="hidden text-[12px] sm:inline" style={{ color: 'var(--color-ink-subtle)' }}>Read-only preview</span>
                </div>
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <button type="button" onClick={() => { void copyLink(); }} className="h-10 flex-1 rounded-full border px-4 text-[13px] font-medium md:flex-none" style={{ borderColor: 'var(--color-hairline)', background: 'var(--color-surface-2)', color: 'var(--color-ink-strong)' }}>
                {linkNote}
              </button>
              <button type="button" disabled={opening} onClick={openInPlayground} className="inline-flex h-10 flex-[1.4] items-center justify-center gap-2 rounded-full px-4 text-[13px] font-semibold disabled:opacity-60 md:flex-none" style={{ background: 'var(--color-accent)', color: 'var(--color-accent-ink)', boxShadow: '0 6px 18px color-mix(in srgb, var(--color-accent) 32%, transparent)' }}>
                {opening ? 'Opening…' : 'Open in Playground'}
                <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
            </div>
          </header>

          <div className="glass mx-3 mt-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-[20px] sm:mx-4 md:flex-row">
            <aside className="flex shrink-0 flex-col border-b md:w-[240px] md:border-b-0 md:border-r" style={{ background: 'var(--color-surface)', borderColor: 'var(--color-hairline)' }}>
              <button
                type="button"
                aria-expanded={filesOpen}
                onClick={() => setFilesOpen((open) => !open)}
                className="flex items-center justify-between px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider md:cursor-default"
                style={{ color: 'var(--color-ink-subtle)' }}
              >
                <span>Files · {paths.length}</span>
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" className="md:hidden" style={{ transform: filesOpen ? 'rotate(90deg)' : undefined }}><path d="M4 2.2 L8 6 L4 9.8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
              <nav aria-label="Shared files" className={`${filesOpen ? 'block' : 'hidden'} max-h-[34dvh] overflow-y-auto px-2 pb-2 md:block md:max-h-none md:min-h-0 md:flex-1`}>
                {groups.map(([folder, items]) => (
                  <div key={folder || '/'} className="mb-1">
                    {folder && (
                      <p className="flex items-center gap-1.5 px-2 py-1 text-[12px]" style={{ color: 'var(--color-ink-subtle)' }}>
                        <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 4.5a1.5 1.5 0 0 1 1.5-1.5h3l1.5 1.8H13a1.5 1.5 0 0 1 1.5 1.5v5.2A1.5 1.5 0 0 1 13 13H3a1.5 1.5 0 0 1-1.5-1.5z" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" /></svg>
                        {folder}
                      </p>
                    )}
                    <ul className={folder ? 'ml-2' : ''}>
                      {items.map((path) => {
                        const active = path === selected;
                        return (
                          <li key={path}>
                            <button
                              type="button"
                              aria-current={active ? 'true' : undefined}
                              onClick={() => setSelected(path)}
                              className="flex h-9 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left text-[13px] transition-colors hover:bg-[var(--color-surface-2)]"
                              style={{
                                background: active ? 'color-mix(in srgb, var(--color-accent) 16%, transparent)' : undefined,
                                color: active ? 'var(--color-ink-strong)' : 'var(--color-ink)',
                              }}
                            >
                              <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] text-[8px] font-bold" style={{ background: path.endsWith('.move') ? 'color-mix(in srgb, var(--color-accent) 22%, transparent)' : 'var(--color-surface-2)', color: path.endsWith('.move') ? 'var(--color-accent-soft)' : 'var(--color-ink-subtle)' }}>
                                {path.endsWith('.move') ? 'M' : path.endsWith('.toml') ? 'T' : /\.(tsx?|jsx?)$/.test(path) ? 'TS' : '·'}
                              </span>
                              <span className="truncate" style={{ fontFamily: 'var(--font-mono)' }}>{fileName(path)}</span>
                              <span className="ml-auto shrink-0 text-[11px] tabular-nums" style={{ color: 'var(--color-ink-subtle)' }}>{countLines(payload.files[path])}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </nav>
            </aside>

            <section className="flex min-h-0 min-w-0 flex-1 flex-col">
              <div className="flex h-11 shrink-0 items-center gap-2 border-b px-3" style={{ borderColor: 'var(--color-hairline)' }}>
                <span className="inline-flex h-8 max-w-full items-center gap-2 rounded-t-lg border-b-2 px-2 text-[13px]" style={{ borderColor: 'var(--color-accent)', color: 'var(--color-ink-strong)' }}>
                  <span className="truncate" style={{ fontFamily: 'var(--font-mono)' }}>{selected}</span>
                </span>
                <span className="hidden text-[12px] sm:inline" style={{ color: 'var(--color-ink-subtle)' }}>{countLines(current)} lines · read-only</span>
                <button type="button" onClick={() => { void copyFile(); }} className="ml-auto h-8 shrink-0 rounded-full border px-3 text-[12.5px]" style={{ borderColor: 'var(--color-hairline)', background: 'var(--color-surface-2)', color: 'var(--color-ink-strong)' }}>
                  {fileNote}
                </button>
              </div>
              <div className="relative min-h-0 flex-1" style={{ background: dark ? EDITOR_SURFACE.dark : EDITOR_SURFACE.light }}>
                <EditorWatermark dark={dark} />
                <div className="relative z-[1] h-full">
                <Editor
                  height="100%"
                  path={`share/${selected}`}
                  language={languageOf(selected)}
                  beforeMount={(monaco) => { registerMove(monaco); prepareTypeScript(monaco); paintEditorTheme(monaco); }}
                  onMount={(editor, monaco) => { paintEditorTheme(monaco); setApi({ editor, monaco }); }}
                  value={current}
                  theme="yeti-dark"
                  loading={<p className="p-4 text-[13px]" style={{ color: 'var(--color-ink-subtle)' }}>Loading code…</p>}
                  options={{
                    readOnly: true,
                    domReadOnly: true,
                    minimap: { enabled: minimap, renderCharacters: false, maxColumn: 80, showSlider: 'always' },
                    fontSize: 13,
                    fontFamily: 'var(--font-mono), ui-monospace, SFMono-Regular, Menlo, monospace',
                    wordWrap: 'on',
                    automaticLayout: true,
                    padding: { top: 16, bottom: 16 },
                    scrollBeyondLastLine: false,
                    renderLineHighlight: 'none',
                    overviewRulerLanes: 0,
                    scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
                  }}
                />
                </div>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
