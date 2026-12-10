// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useRef } from 'react';

export default function Sash({
  axis,
  label,
  onMove,
  onReset,
}: {
  axis: 'x' | 'y';
  label: string;
  onMove: (delta: number) => void;
  onReset: () => void;
}) {
  const last = useRef(0);
  const dragging = useRef(false);
  const horizontal = axis === 'y';

  const endDrag = (node: HTMLElement, pointerId: number) => {
    dragging.current = false;
    if (node.hasPointerCapture(pointerId)) node.releasePointerCapture(pointerId);
    document.body.style.cursor = '';
  };

  return (
    <div
      role="separator"
      aria-orientation={horizontal ? 'horizontal' : 'vertical'}
      aria-label={label}
      title="Drag to resize. Double-click to reset."
      onDoubleClick={onReset}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        dragging.current = true;
        last.current = horizontal ? event.clientY : event.clientX;
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // A real pointer captures so the drag continues outside the handle.
        }
        document.body.style.cursor = horizontal ? 'ns-resize' : 'ew-resize';
      }}
      onPointerMove={(event) => {
        if (!dragging.current) return;
        const point = horizontal ? event.clientY : event.clientX;
        const delta = point - last.current;
        last.current = point;
        if (delta !== 0) onMove(delta);
      }}
      onPointerUp={(event) => endDrag(event.currentTarget, event.pointerId)}
      onPointerCancel={(event) => endDrag(event.currentTarget, event.pointerId)}
      className={horizontal
        ? 'group relative z-30 hidden h-2 shrink-0 cursor-ns-resize touch-none md:block'
        : 'group relative z-30 hidden w-2 shrink-0 cursor-ew-resize touch-none md:block'}
    >
      <span
        className={`pointer-events-none absolute rounded-full bg-white/55 opacity-0 transition-opacity group-hover:opacity-100 ${horizontal ? 'left-1/2 top-1/2 h-1 w-8 -translate-x-1/2 -translate-y-1/2' : 'left-1/2 top-1/2 h-8 w-1 -translate-x-1/2 -translate-y-1/2'}`}
      />
    </div>
  );
}
