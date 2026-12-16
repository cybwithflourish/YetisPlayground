// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { useDismiss } from './useDismiss';

export const THEME_STORAGE = 'yeti-playground-theme';
export type ThemeChoice = 'system' | 'light' | 'dark';

export function readThemeChoice(): ThemeChoice {
  if (typeof window === 'undefined') return 'system';
  const stored = localStorage.getItem(THEME_STORAGE);
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}

export function applyTheme(choice: ThemeChoice) {
  const root = document.documentElement;
  if (choice === 'system') delete root.dataset.theme;
  else root.dataset.theme = choice;
  if (choice === 'system') localStorage.removeItem(THEME_STORAGE);
  else localStorage.setItem(THEME_STORAGE, choice);
}

export function useTheme() {
  const [choice, setChoice] = useState<ThemeChoice>('system');
  const [resolved, setResolved] = useState<'light' | 'dark'>('light');

  useLayoutEffect(() => {
    const initial = readThemeChoice();
    setChoice(initial);
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const resolve = () => {
      const pinned = document.documentElement.dataset.theme;
      setResolved(pinned === 'light' || pinned === 'dark' ? pinned : media.matches ? 'dark' : 'light');
    };
    resolve();
    media.addEventListener('change', resolve);
    return () => media.removeEventListener('change', resolve);
  }, [choice]);

  const setTheme = (next: ThemeChoice) => {
    applyTheme(next);
    setChoice(next);
  };

  return { choice, resolved, setTheme };
}

/** Brand mark. Wide: "Yeti's [icon] Playground". Narrow: the icon alone, in the space "yp." used. */
export function Wordmark() {
  return (
    <span role="img" aria-label="Yeti's Playground" className="wordmark font-semibold tracking-tight whitespace-nowrap">
      <span className="wordmark-full" aria-hidden="true">
        Yeti&apos;s
        <img src="/yp-icon-128.webp" alt="" width={64} height={64} className="wordmark-icon" draggable={false} />
        Playground
      </span>
      <span className="wordmark-short" aria-hidden="true">
        <img src="/yp-icon-128.webp" alt="" width={64} height={64} className="wordmark-icon wordmark-icon-solo" draggable={false} />
      </span>
    </span>
  );
}

const OPTIONS: { id: ThemeChoice; label: string; title: string }[] = [
  { id: 'system', label: 'Auto', title: 'Auto. Follow the system light or dark setting.' },
  { id: 'light', label: 'Light', title: 'Light appearance.' },
  { id: 'dark', label: 'Dark', title: 'Dark appearance.' },
];

export function ThemeToggle() {
  const { choice, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  useDismiss(rootRef, open, () => setOpen(false));

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label="Appearance: Light, Dark, or Auto"
        title={choice === 'light' ? 'Light appearance' : choice === 'dark' ? 'Dark appearance' : 'Auto appearance'}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="h-11 w-full rounded-full bg-white/10 px-3 text-[13px] text-white md:h-9 md:w-auto"
      >
        {choice === 'light' ? 'Light' : choice === 'dark' ? 'Dark' : 'Auto'}
      </button>
      {open && (
        <div className="menu-panel static z-50 mt-2 w-full rounded-2xl p-2 text-[13px] md:absolute md:right-0 md:top-12 md:mt-0 md:w-40">
          <p className="px-2 pt-1 pb-2 text-[11px] font-medium uppercase tracking-[0.14em] text-white/55">Light, Dark, or Auto</p>
          {OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              title={option.title}
              onClick={() => { setTheme(option.id); setOpen(false); }}
              className="flex min-h-11 w-full items-center justify-between rounded-xl px-2 py-2 text-left hover:bg-white/10 md:min-h-0"
            >
              {option.label}
              {choice === option.id ? <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--color-accent-soft)' }} /> : <span className="h-1.5 w-1.5" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
