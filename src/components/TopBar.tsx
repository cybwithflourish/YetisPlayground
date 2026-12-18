// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ThemeToggle, Wordmark } from '@/components/Theme';

export default function TopBar({
  children = null,
  leading,
  primary,
}: {
  children?: React.ReactNode;
  leading?: React.ReactNode;
  primary?: React.ReactNode;
}) {
  const pathname = usePathname();
  const onDocs = pathname === '/docs' || pathname.startsWith('/docs/');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px)');
    const close = () => { if (media.matches) setOpen(false); };
    media.addEventListener('change', close);
    return () => media.removeEventListener('change', close);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('[role="dialog"][aria-modal="true"]')) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  // On phones the menu is an overlay. Any action inside it closes the menu, or the open panel would sit on
  // top of what the action just opened (the guide sheet, a panel) and swallow the next taps.
  const closeAfterAction = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!open) return;
    const target = event.target as HTMLElement;
    if (!target.closest('button, a') || target.closest('[data-keep-menu]')) return;
    setOpen(false);
  };

  return (
    <div className="px-3 pt-3 sm:px-4">
      <div className="topbar glass-bar relative w-full rounded-[22px] px-3 py-2 sm:px-4" style={{ colorScheme: 'dark' }}>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Link href="/" className="shrink-0 text-[15px] text-inherit no-underline">
            <Wordmark />
          </Link>
          {leading ? <div className="hidden min-w-0 items-center gap-2 sm:flex">{leading}</div> : null}
          <div className="ml-auto flex shrink-0 items-center gap-2 md:hidden">
            {primary}
            <button
              type="button"
              aria-label={open ? 'Close menu' : 'Open menu'}
              aria-expanded={open}
              onClick={() => setOpen((value) => !value)}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                {open ? (
                  <path d="M4 4 L12 12 M12 4 L4 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                ) : (
                  <path d="M2.5 4.5 H13.5 M2.5 8 H13.5 M2.5 11.5 H13.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                )}
              </svg>
            </button>
          </div>
          <div className={`${open ? 'flex' : 'hidden'} absolute left-0 right-0 top-[calc(100%+0.5rem)] z-40 max-h-[70dvh] flex-col gap-3 overflow-auto rounded-[22px] p-3 md:static md:z-auto md:ml-auto md:flex md:max-h-none md:flex-row md:items-center md:gap-2 md:overflow-visible md:bg-transparent md:p-0`} style={open ? { background: '#1B1B1F', border: '1px solid rgb(255 255 255 / 0.12)' } : undefined} onClick={closeAfterAction}>
            <Link
              href="/docs"
              aria-current={onDocs ? 'page' : undefined}
              className="inline-flex h-11 w-full items-center justify-center rounded-full bg-white/10 px-3.5 text-[13px] font-semibold text-white no-underline md:h-9 md:w-auto"
            >
              Docs
            </Link>
            {children}
            <div data-keep-menu className="contents"><ThemeToggle /></div>
            <div className="hidden items-center gap-2 md:flex">{primary}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
