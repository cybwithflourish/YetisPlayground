// SPDX-License-Identifier: GPL-3.0-only

export const BALANCE_REFRESH = 'yeti-balance-refresh';

export function requestBalanceRefresh() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(BALANCE_REFRESH));
}
