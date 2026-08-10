// Mirrors the API's TransactionChannel enum (transaction.entity.ts) — the
// values themselves stay fixed here, only the display labels are i18n'd
// (DROPDOWN_VALUES.TXN_CHANNELS in en.json/kn.json), same pattern as
// account-type-options.constant.ts.

import type { TranslateService } from '@ngx-translate/core';
import { formatEnumLabel } from '../utils/format.util';

export interface TxnChannelOption {
  value: string;
  label: string; // i18n key
}

export const TXN_CHANNEL_OPTIONS: TxnChannelOption[] = [
  { value: 'BRANCH', label: 'DROPDOWN_VALUES.TXN_CHANNELS.BRANCH' },
  { value: 'ATM',     label: 'DROPDOWN_VALUES.TXN_CHANNELS.ATM' },
  { value: 'ONLINE',  label: 'DROPDOWN_VALUES.TXN_CHANNELS.ONLINE' },
  { value: 'MOBILE',  label: 'DROPDOWN_VALUES.TXN_CHANNELS.MOBILE' },
  { value: 'NEFT',    label: 'DROPDOWN_VALUES.TXN_CHANNELS.NEFT' },
  { value: 'RTGS',    label: 'DROPDOWN_VALUES.TXN_CHANNELS.RTGS' },
  { value: 'IMPS',    label: 'DROPDOWN_VALUES.TXN_CHANNELS.IMPS' },
  { value: 'UPI',     label: 'DROPDOWN_VALUES.TXN_CHANNELS.UPI' },
  // SYSTEM (interest posting, auto-sweeps, batch jobs) is backend-only —
  // never offered as a pick in the teller transaction form, but a real
  // value on transactions this app displays, so it's still translated here.
  { value: 'SYSTEM',  label: 'DROPDOWN_VALUES.TXN_CHANNELS.SYSTEM' },
];

/** Translated transaction-channel name for a raw enum value — see
 * account-type-options.constant.ts's [[accountTypeLabel]] for the same
 * reasoning (falls back to [[formatEnumLabel]] for anything outside the
 * known enum). */
export function txnChannelLabel(value: string | null | undefined, translate: TranslateService): string {
  if (!value) return '';
  const key = TXN_CHANNEL_OPTIONS.find((c) => c.value === value)?.label;
  return key ? translate.instant(key) : formatEnumLabel(value);
}
