// SPDX-License-Identifier: GPL-3.0-only

'use client';

import { useCurrentNetwork } from '@mysten/dapp-kit-react';
import type { NetworkName } from '@/lib/types';

export function useActiveNetwork(): NetworkName {
  const current = useCurrentNetwork();
  return current === 'mainnet' ? 'mainnet' : 'testnet';
}
