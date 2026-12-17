/**
 * What can happen to a bank or branch over its life on the platform, and
 * the reasons a person must pick when switching one off. Codes, not text:
 * the screens translate them (LIFECYCLE.ACTION.* / LIFECYCLE.REASON.*).
 */
export const LIFECYCLE_ACTIONS = [
  'ONBOARDED',
  'DEPLOYED',
  'UNDEPLOYED',
  'SUSPENDED',
  'REACTIVATED',
  'HOSTING_CHANGED',
  'BRANCH_DEPLOYED',
  'BRANCH_SUSPENDED',
  'BRANCH_REACTIVATED',
  'LICENCE_ISSUED',
] as const;
export type LifecycleAction = (typeof LIFECYCLE_ACTIONS)[number];

/** Reasons offered for each "switch off" action. OTHER always needs a note. */
export const LIFECYCLE_REASONS = {
  SUSPENDED: ['NON_PAYMENT', 'COMPLIANCE', 'BANK_REQUEST', 'SECURITY', 'CONTRACT_ENDED', 'MOVED_TO_OFFICE_SERVER', 'OTHER'],
  UNDEPLOYED: ['SETUP_INCOMPLETE', 'COMPLIANCE', 'BANK_REQUEST', 'NON_PAYMENT', 'MOVED_TO_OFFICE_SERVER', 'OTHER'],
  BRANCH_SUSPENDED: ['BRANCH_CLOSED', 'BRANCH_MERGED', 'TEMPORARY_CLOSURE', 'NON_PAYMENT', 'BANK_REQUEST', 'COMPLIANCE', 'OTHER'],
  HOSTING_CHANGED: ['BANK_REQUEST', 'NO_INTERNET', 'DATA_IN_OFFICE', 'COST', 'OTHER'],
} as const satisfies Partial<Record<LifecycleAction, readonly string[]>>;

export const ALL_LIFECYCLE_REASONS = Array.from(
  new Set(Object.values(LIFECYCLE_REASONS).flat()),
) as string[];

export const HOSTING_MODELS = ['CLOUD', 'ON_PREMISE'] as const;
export type HostingModel = (typeof HOSTING_MODELS)[number];
