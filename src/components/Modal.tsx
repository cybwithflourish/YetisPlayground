// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useEffect, useRef, type ReactNode } from 'react';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * A solid, opaque dialog over a dimmed scrim. Escape and a click on the scrim close it,
 * Tab stays inside, the page behind does not scroll, and focus returns where it was.
 * The element marked `data-autofocus` gets focus first.
 */
export default function Modal({
  onClose,
  labelledBy,
  children,
  className = '',
  size = 'sm',
  describedBy,
}: {
  onClose: () => void;
  labelledBy: string;
  children: ReactNode;
  className?: string;
  /** sm 384px, md 640px, lg 780px. */
  size?: 'sm' | 'md' | 'lg';
  describedBy?: string;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  const pressedScrim = useRef(false);

  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    const panel = panelRef.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const first = panel?.querySelector<HTMLElement>('[data-autofocus]') ?? panel?.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();
    if (first instanceof HTMLInputElement) first.select();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== 'Tab' || !panel) return;
      const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (items.length === 0) return;
      const head = items[0];
      const tail = items[items.length - 1];
      if (event.shiftKey && document.activeElement === head) {
        event.preventDefault();
        tail.focus();
      } else if (!event.shiftKey && document.activeElement === tail) {
        event.preventDefault();
        head.focus();
      }
    };

    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, []);

  return (
    <div
      className="dialog-scrim fixed inset-0 z-50 flex items-center justify-center p-4"
      onMouseDown={(event) => { pressedScrim.current = event.target === event.currentTarget; }}
      onClick={(event) => {
        if (pressedScrim.current && event.target === event.currentTarget) closeRef.current();
        pressedScrim.current = false;
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        className={`dialog-surface w-full ${size === 'lg' ? 'max-w-[780px]' : size === 'md' ? 'max-w-[640px]' : 'max-w-sm'} rounded-[20px] p-5 sm:p-6 ${className}`}
      >
        {children}
      </div>
    </div>
  );
}
