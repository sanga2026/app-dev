import { BillingCycle } from '../models/bank.model';

// STATE_ENUM — the value drives real billing math, so it stays fixed; only
// the label is centrally managed (DROPDOWN_VALUES.BILLING_CYCLES in en/kn.json).
export const BILLING_CYCLE_OPTIONS: { value: BillingCycle; label: string }[] = [
  { value: 'MONTHLY',     label: 'DROPDOWN_VALUES.BILLING_CYCLES.MONTHLY' },
  { value: 'QUARTERLY',   label: 'DROPDOWN_VALUES.BILLING_CYCLES.QUARTERLY' },
  { value: 'HALF_YEARLY', label: 'DROPDOWN_VALUES.BILLING_CYCLES.HALF_YEARLY' },
  { value: 'ANNUAL',      label: 'DROPDOWN_VALUES.BILLING_CYCLES.ANNUAL' },
];
