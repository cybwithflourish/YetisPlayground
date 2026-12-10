// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useLayoutEffect, useState } from 'react';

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

export function Wordmark() {
  return (
    <span className="font-semibold tracking-tight whitespace-nowrap">
      <span className="wordmark-full">Yeti's Playground</span>
      <span className="wordmark-short">yp.</span>
    </span>
  );
}

const OPTIONS: { id: ThemeChoice; label: string }[] = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

export function ThemeToggle() {
  const { choice, setTheme } = useTheme();
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        aria-label="Appearance"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="h-9 px-3 rounded-full text-[13px] bg-white/10 text-white"
      >
        {choice === 'light' ? 'Light' : choice === 'dark' ? 'Dark' : 'Auto'}
      </button>
      {open && (
        <div className="menu-panel absolute right-0 top-12 z-50 w-40 rounded-2xl p-2 text-[13px]">
          <p className="px-2 pt-1 pb-2 text-[11px] font-medium uppercase tracking-[0.14em] text-white/55">Appearance</p>
          {OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => { setTheme(option.id); setOpen(false); }}
              className="flex w-full items-center justify-between rounded-xl px-2 py-2 text-left hover:bg-white/10"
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
