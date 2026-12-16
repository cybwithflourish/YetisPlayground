// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useLayoutEffect, useState } from 'react';

/** Follows the page's light or dark appearance, including the theme toggle. */
export function usePageDark(): boolean {
  const [dark, setDark] = useState(false);
  useLayoutEffect(() => {
    const read = () => setDark(getComputedStyle(document.documentElement).colorScheme.includes('dark'));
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
  return dark;
}

/** A very faint brand mark behind the code, like the VS Code empty-editor watermark. */
export default function EditorWatermark({ dark }: { dark: boolean }) {
  return (
    <div aria-hidden="true" className="editor-watermark pointer-events-none absolute inset-0 z-0 flex items-center justify-center select-none">
      <img
        src={dark ? '/yp-watermark-white-800.webp' : '/yp-watermark-navy-800.webp'}
        alt=""
        width={800}
        height={262}
        draggable={false}
        data-dark={dark ? 'true' : 'false'}
        className="editor-watermark-img"
      />
    </div>
  );
}

/** Editor colours shared by the playground and the share page. The editor is see-through so the watermark shows. */
export const EDITOR_SURFACE = { dark: '#16161A', light: '#F7F7F4' } as const;

export function editorThemeColors(dark: boolean): Record<string, string> {
  const surface = dark ? EDITOR_SURFACE.dark : EDITOR_SURFACE.light;
  return {
    'editor.background': surface + '00',
    'editorGutter.background': surface + '00',
    'minimap.background': surface,
    'minimapSlider.background': dark ? '#ffffff1f' : '#0000001a',
    'minimapSlider.hoverBackground': dark ? '#ffffff2e' : '#00000026',
    'minimapSlider.activeBackground': dark ? '#ffffff3d' : '#00000033',
    'editorStickyScroll.background': surface,
    'editorWidget.background': dark ? '#1E1E23' : '#FFFFFF',
  };
}
