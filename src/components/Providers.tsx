// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { DAppKitProvider } from '@mysten/dapp-kit-react';
import type { ReactNode } from 'react';
import { dAppKit } from '@/lib/dapp-kit';
import { SessionSignerProvider } from './SessionSigner';

export default function Providers({ children }: { children: ReactNode }) {
  return (
    <DAppKitProvider dAppKit={dAppKit}>
      <SessionSignerProvider>{children}</SessionSignerProvider>
    </DAppKitProvider>
  );
}
