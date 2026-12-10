// SPDX-License-Identifier: GPL-3.0-only

import Link from 'next/link';
import { ThemeToggle, Wordmark } from '@/components/Theme';

export default function TopBar({ children, leading }: { children: React.ReactNode; leading?: React.ReactNode }) {
  return (
    <div className="px-3 pt-3 sm:px-4">
      <div className="topbar glass-bar flex w-full flex-wrap items-center gap-2 rounded-[22px] px-3 py-2 sm:rounded-full sm:px-4" style={{ colorScheme: 'dark' }}>
        <Link href="/" className="shrink-0 text-[15px] text-inherit no-underline">
          <Wordmark />
        </Link>
        {leading}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {children}
          <ThemeToggle />
        </div>
      </div>
    </div>
  );
}
