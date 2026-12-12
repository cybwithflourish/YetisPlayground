// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useEffect, useRef, type RefObject } from 'react';

/**
 * Closes a dropdown or popover when the user presses Escape or presses anywhere
 * outside `ref`. Clicks inside the Sui wallet connect modal never count as outside.
 */
export function useDismiss(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void) {
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      const path = event.composedPath();
      if (ref.current && path.includes(ref.current)) return;
      if (path.some((node) => node instanceof Element && node.tagName.startsWith('MYSTEN-DAPP-KIT'))) return;
      closeRef.current();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, ref]);
}
