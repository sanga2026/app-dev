// Account type / status vocabularies — these are STATE_ENUM values (code
// branches on the specific string, e.g. isLoanType()/isDepositWithTenure()),
// so the values themselves stay fixed here. Only the display labels are
// centrally managed + i18n'd (DROPDOWN_VALUES.ACCOUNT_TYPES/.ACCOUNT_STATUSES
// in en.json/kn.json) — single source instead of the 3-4 hand-duplicated
// copies this consolidates.

import type { TranslateService } from '@ngx-translate/core';
import { formatEnumLabel } from '../utils/format.util';

export interface AccountTypeOption {
  value: string;
  label: string; // i18n key
  category: 'DEPOSIT' | 'LOAN';
}

export const ACCOUNT_TYPE_OPTIONS: AccountTypeOption[] = [
  { value: 'SAVINGS',              label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.SAVINGS',              category: 'DEPOSIT' },
  { value: 'SAVINGS_BASIC',        label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.SAVINGS_BASIC',        category: 'DEPOSIT' },
  { value: 'CURRENT',              label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.CURRENT',              category: 'DEPOSIT' },
  { value: 'FIXED_DEPOSIT',        label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.FIXED_DEPOSIT',        category: 'DEPOSIT' },
  // Agent-collected daily deposit. Its own type, not a flavour of RD - it
  // carries a cost of collection and its own ledger head.
  { value: 'PIGMY',                label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.PIGMY',                category: 'DEPOSIT' },
  { value: 'RECURRING_DEPOSIT',    label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.RECURRING_DEPOSIT',    category: 'DEPOSIT' },
  { value: 'NRE_SAVINGS',          label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.NRE_SAVINGS',          category: 'DEPOSIT' },
  { value: 'NRO_SAVINGS',          label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.NRO_SAVINGS',          category: 'DEPOSIT' },
  { value: 'SHARE',                label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.SHARE',                category: 'DEPOSIT' },
  { value: 'CASH_CREDIT',          label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.CASH_CREDIT',          category: 'LOAN' },
  { value: 'OVERDRAFT',            label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.OVERDRAFT',            category: 'LOAN' },
  { value: 'HOME_LOAN',            label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.HOME_LOAN',            category: 'LOAN' },
  { value: 'PERSONAL_LOAN',        label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.PERSONAL_LOAN',        category: 'LOAN' },
  { value: 'AUTO_LOAN',            label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.AUTO_LOAN',            category: 'LOAN' },
  { value: 'GOLD_LOAN',            label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.GOLD_LOAN',            category: 'LOAN' },
  { value: 'EDUCATION_LOAN',       label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.EDUCATION_LOAN',       category: 'LOAN' },
  { value: 'AGRICULTURE_LOAN',     label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.AGRICULTURE_LOAN',     category: 'LOAN' },
  { value: 'MICROFINANCE',         label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.MICROFINANCE',         category: 'LOAN' },
  { value: 'CONSUMER_DURABLE_LOAN',label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.CONSUMER_DURABLE_LOAN', category: 'LOAN' },
  { value: 'TERM_LOAN',            label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.TERM_LOAN',            category: 'LOAN' },
  { value: 'WORKING_CAPITAL',      label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.WORKING_CAPITAL',      category: 'LOAN' },
  { value: 'TRADE_FINANCE',        label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.TRADE_FINANCE',        category: 'LOAN' },
  { value: 'SYNDICATED_LOAN',      label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.SYNDICATED_LOAN',      category: 'LOAN' },
  { value: 'BILL_DISCOUNTING',     label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.BILL_DISCOUNTING',     category: 'LOAN' },
  { value: 'LOAN_AGAINST_DEPOSIT', label: 'DROPDOWN_VALUES.ACCOUNT_TYPES.LOAN_AGAINST_DEPOSIT', category: 'LOAN' },
];

export const ACCOUNT_SUBTYPE_MAP: Record<string, string[]> = {
  SAVINGS:              ['REGULAR', 'SALARY', 'BSBD_PMJDY', 'SENIOR_CITIZEN', 'MINOR', 'NRI'],
  SAVINGS_BASIC:        ['REGULAR', 'BSBD_PMJDY'],
  CURRENT:              ['REGULAR', 'PREMIUM', 'STARTUP', 'CORPORATE', 'FLEXI'],
  FIXED_DEPOSIT:        ['REGULAR', 'SENIOR_CITIZEN', 'TAX_SAVER_80C', 'FLEXI_FD', 'CUMULATIVE', 'NON_CUMULATIVE', 'RECURRING'],
  RECURRING_DEPOSIT:    ['REGULAR', 'FLEXIBLE', 'SENIOR_CITIZEN'],
  NRE_SAVINGS:          ['REGULAR', 'PREMIUM', 'JOINT'],
  NRO_SAVINGS:          ['REGULAR', 'PREMIUM'],
  SHARE:                ['REGULAR'],
  HOME_LOAN:            ['REGULAR', 'TOP_UP', 'PLOT_PURCHASE', 'UNDER_CONSTRUCTION', 'BALANCE_TRANSFER', 'NRI'],
  PERSONAL_LOAN:        ['REGULAR', 'SALARY', 'PENSIONER', 'GOLD_SECURITY', 'DOCTOR_LOAN', 'CONSUMER_DURABLE'],
  AUTO_LOAN:            ['CAR_NEW', 'CAR_USED', 'TWO_WHEELER', 'COMMERCIAL_VEHICLE', 'ELECTRIC_VEHICLE'],
  GOLD_LOAN:            ['REGULAR', 'OVERDRAFT_AGAINST_GOLD', 'BULLET_REPAYMENT'],
  EDUCATION_LOAN:       ['DOMESTIC', 'ABROAD', 'VOCATIONAL', 'SKILL_DEVELOPMENT'],
  CASH_CREDIT:          ['AGAINST_STOCK', 'AGAINST_PROPERTY', 'AGAINST_RECEIVABLES'],
  OVERDRAFT:            ['AGAINST_FD', 'AGAINST_SALARY', 'AGAINST_PROPERTY', 'AGAINST_SHARES'],
  LOAN_AGAINST_DEPOSIT: ['REGULAR'],
};

export const LOAN_TYPE_VALUES: string[] = [
  'CASH_CREDIT', 'OVERDRAFT', 'HOME_LOAN', 'PERSONAL_LOAN', 'AUTO_LOAN', 'GOLD_LOAN', 'EDUCATION_LOAN',
  'AGRICULTURE_LOAN', 'MICROFINANCE', 'CONSUMER_DURABLE_LOAN', 'TERM_LOAN', 'WORKING_CAPITAL',
  'TRADE_FINANCE', 'SYNDICATED_LOAN', 'BILL_DISCOUNTING', 'LOAN_AGAINST_DEPOSIT',
];

export const DEPOSIT_WITH_TENURE_VALUES: string[] = ['FIXED_DEPOSIT', 'RECURRING_DEPOSIT'];

// Mirrors the backend's INTEREST_BEARING_ACCOUNT_TYPES exactly (deposit-
// interest.util.ts) — deliberately excludes CURRENT and SHARE, which never
// accrue interest at all, so Simple/Compound is never a real choice there.
export const INTEREST_BEARING_ACCOUNT_TYPES: string[] = [
  'SAVINGS', 'SAVINGS_BASIC', 'NRE_SAVINGS', 'NRO_SAVINGS', 'FIXED_DEPOSIT', 'RECURRING_DEPOSIT',
];

// Mirrors the backend's NOMINEE_REQUIRED_ACCOUNT_TYPES exactly (deposit-
// interest.util.ts) — every personal deposit/share holding, minus CURRENT
// (a business/company account, no individual "nominee" concept). No LOAN_*
// type is ever in this list — it's never even relevant there, since the
// Open-Account form this drives (customer-accounts.component.ts) only ever
// offers non-LOAN-category products to begin with.
export const NOMINEE_REQUIRED_TYPES: string[] = [
  'SAVINGS', 'SAVINGS_BASIC', 'NRE_SAVINGS', 'NRO_SAVINGS', 'FIXED_DEPOSIT', 'RECURRING_DEPOSIT', 'SHARE',
];

export const ACCOUNT_STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: 'ACTIVE',           label: 'DROPDOWN_VALUES.ACCOUNT_STATUSES.ACTIVE' },
  { value: 'DORMANT',          label: 'DROPDOWN_VALUES.ACCOUNT_STATUSES.DORMANT' },
  { value: 'INOPERATIVE',      label: 'DROPDOWN_VALUES.ACCOUNT_STATUSES.INOPERATIVE' },
  { value: 'FROZEN',           label: 'DROPDOWN_VALUES.ACCOUNT_STATUSES.FROZEN' },
  { value: 'BLOCKED',          label: 'DROPDOWN_VALUES.ACCOUNT_STATUSES.BLOCKED' },
  { value: 'CLOSED',           label: 'DROPDOWN_VALUES.ACCOUNT_STATUSES.CLOSED' },
  { value: 'NPA',              label: 'DROPDOWN_VALUES.ACCOUNT_STATUSES.NPA' },
  { value: 'UNDER_LITIGATION', label: 'DROPDOWN_VALUES.ACCOUNT_STATUSES.UNDER_LITIGATION' },
];

/** Translated account/loan type name for a raw enum value (e.g. "HOME_LOAN"
 * -> "Home Loan", properly through DROPDOWN_VALUES.ACCOUNT_TYPES so it
 * responds to a language switch) — falls back to [[formatEnumLabel]] only
 * for a value that isn't in ACCOUNT_TYPE_OPTIONS (a bank-defined custom
 * type/subtype, which has no pre-authored translation to look up). */
export function accountTypeLabel(value: string | null | undefined, translate: TranslateService): string {
  if (!value) return '';
  const key = ACCOUNT_TYPE_OPTIONS.find((t) => t.value === value)?.label;
  return key ? translate.instant(key) : formatEnumLabel(value);
}

/** Translated account lifecycle-status name for a raw enum value — see
 * [[accountTypeLabel]]'s doc comment for the same reasoning. */
export function accountStatusLabel(value: string | null | undefined, translate: TranslateService): string {
  if (!value) return '';
  const key = ACCOUNT_STATUS_OPTIONS.find((s) => s.value === value)?.label;
  return key ? translate.instant(key) : formatEnumLabel(value);
}
