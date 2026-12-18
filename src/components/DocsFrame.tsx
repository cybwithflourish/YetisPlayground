// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import TopBar from '@/components/TopBar';
import type { DocGroup } from '@/lib/site-docs';
import type { MarkdownHeading } from '@/lib/markdown';

export default function DocsFrame({
  groups,
  current,
  headings,
  children,
}: {
  groups: DocGroup[];
  current: string;
  headings: MarkdownHeading[];
  children: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeId, setActiveId] = useState(headings[0]?.id ?? '');
  const currentLabel = groups.flatMap((group) => group.items).find((item) => item.slug === current)?.label ?? 'Docs';

  useEffect(() => {
    setMenuOpen(false);
  }, [current]);

  useEffect(() => {
    const nodes = headings
      .map((heading) => document.getElementById(heading.id))
      .filter((node): node is HTMLElement => Boolean(node));
    if (nodes.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting);
        if (visible[0]?.target.id) setActiveId(visible[0].target.id);
      },
      { rootMargin: '0px 0px -65% 0px', threshold: [0, 1] },
    );
    for (const node of nodes) observer.observe(node);
    return () => observer.disconnect();
  }, [headings]);

  const nav = (
    <nav aria-label="Documentation" className="flex flex-col gap-5">
      {groups.map((group) => (
        <div key={group.title}>
          <p className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--color-ink-subtle)' }}>{group.title}</p>
          <ul className="mt-1.5 flex flex-col">
            {group.items.map((item) => {
              const here = item.slug === current;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={here ? 'page' : undefined}
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-11 items-center rounded-lg px-2 text-[14px] no-underline md:min-h-8"
                    style={{
                      color: here ? 'var(--color-accent)' : 'var(--color-ink)',
                      fontWeight: here ? 600 : 400,
                      background: here ? 'var(--color-surface-2)' : 'transparent',
                    }}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen" style={{ background: 'var(--color-canvas)', color: 'var(--color-ink)' }}>
      <TopBar />
      <div className="mx-auto w-full max-w-[1120px] px-4 pb-20 pt-6 sm:px-6">
        <div className="mb-4 md:hidden">
          <button
            type="button"
            aria-expanded={menuOpen}
            aria-controls="docs-menu"
            onClick={() => setMenuOpen((open) => !open)}
            className="inline-flex h-11 w-full items-center justify-between rounded-[12px] border px-4 text-[14px] font-medium"
            style={{ borderColor: 'var(--color-hairline)', background: 'var(--color-surface)', color: 'var(--color-ink-strong)' }}
          >
            <span>{currentLabel}</span>
            <span aria-hidden="true" style={{ color: 'var(--color-ink-subtle)' }}>{menuOpen ? '▲' : '▼'}</span>
          </button>
          {menuOpen && (
            <div id="docs-menu" className="glass mt-2 max-h-[70dvh] overflow-auto rounded-[16px] p-3">
              {nav}
            </div>
          )}
        </div>
        <div className="md:grid md:grid-cols-[13.5rem_minmax(0,1fr)] md:items-start md:gap-8 lg:grid-cols-[13.5rem_minmax(0,1fr)_11.5rem]">
          <aside className="sticky top-6 hidden max-h-[calc(100dvh-2rem)] overflow-auto md:block">{nav}</aside>
          <article className="min-w-0">{children}</article>
          <aside className="sticky top-6 hidden lg:block">
            <nav aria-label="On this page">
              <p className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--color-ink-subtle)' }}>On this page</p>
              <ul className="mt-2 flex flex-col gap-1">
                {headings.map((heading) => (
                  <li key={heading.id} className={heading.level === 3 ? 'pl-3' : undefined}>
                    <a
                      href={'#' + heading.id}
                      className="block py-1 text-[13px] leading-5 no-underline"
                      style={{ color: activeId === heading.id ? 'var(--color-accent)' : 'var(--color-ink-subtle)' }}
                    >
                      {heading.text}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </aside>
        </div>
      </div>
    </div>
  );
}
