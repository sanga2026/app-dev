import { CONTROLLABLE_FEATURES } from './controllable-features.constant';

/**
 * What a bank gets on a plan, in the words the bank reads (docs/plans.md).
 *
 * CORE features come with every plan and can never be switched off: they are
 * the bank's books and its members' money, so a cheaper plan must not leave a
 * compliance gap.
 *
 * OPTIONAL features are the ones a plan includes or leaves out. Each key is a
 * CONTROLLABLE_FEATURES key, so leaving it out of a plan is enforced exactly
 * like a platform exclusion (FeatureAccessService.getExcludedFeaturesForBank).
 */
export interface PlanFeature {
  key: string;
  /** i18n key: the feature's name. */
  labelKey: string;
  /** i18n key: one line on what the bank can do with it. */
  descKey: string;
  icon: string;
  /** Messages also cost per message above the plan's free allowance. */
  metered?: 'SMS' | 'WHATSAPP' | 'EMAIL';
}

export const CORE_PLAN_FEATURES: PlanFeature[] = [
  { key: 'core-members', labelKey: 'PLAN_FEATURES.CORE_MEMBERS', descKey: 'PLAN_FEATURES.CORE_MEMBERS_DESC', icon: 'pi-users' },
  { key: 'core-accounts', labelKey: 'PLAN_FEATURES.CORE_ACCOUNTS', descKey: 'PLAN_FEATURES.CORE_ACCOUNTS_DESC', icon: 'pi-wallet' },
  { key: 'core-loans', labelKey: 'PLAN_FEATURES.CORE_LOANS', descKey: 'PLAN_FEATURES.CORE_LOANS_DESC', icon: 'pi-money-bill' },
  { key: 'core-ledger', labelKey: 'PLAN_FEATURES.CORE_LEDGER', descKey: 'PLAN_FEATURES.CORE_LEDGER_DESC', icon: 'pi-book' },
  { key: 'core-reports', labelKey: 'PLAN_FEATURES.CORE_REPORTS', descKey: 'PLAN_FEATURES.CORE_REPORTS_DESC', icon: 'pi-file-pdf' },
  { key: 'core-staff', labelKey: 'PLAN_FEATURES.CORE_STAFF', descKey: 'PLAN_FEATURES.CORE_STAFF_DESC', icon: 'pi-id-card' },
  { key: 'core-support', labelKey: 'PLAN_FEATURES.CORE_SUPPORT', descKey: 'PLAN_FEATURES.CORE_SUPPORT_DESC', icon: 'pi-question-circle' },
  { key: 'core-safety', labelKey: 'PLAN_FEATURES.CORE_SAFETY', descKey: 'PLAN_FEATURES.CORE_SAFETY_DESC', icon: 'pi-shield' },
];

const OPTIONAL_META: Record<string, Omit<PlanFeature, 'key'>> = {
  'notifications': { labelKey: 'PLAN_FEATURES.NOTIFICATIONS', descKey: 'PLAN_FEATURES.NOTIFICATIONS_DESC', icon: 'pi-bell' },
  'email-notifications': { labelKey: 'PLAN_FEATURES.EMAIL', descKey: 'PLAN_FEATURES.EMAIL_DESC', icon: 'pi-envelope', metered: 'EMAIL' },
  'sms-notifications': { labelKey: 'PLAN_FEATURES.SMS', descKey: 'PLAN_FEATURES.SMS_DESC', icon: 'pi-mobile', metered: 'SMS' },
  'whatsapp-notifications': { labelKey: 'PLAN_FEATURES.WHATSAPP', descKey: 'PLAN_FEATURES.WHATSAPP_DESC', icon: 'pi-whatsapp', metered: 'WHATSAPP' },
  'chat': { labelKey: 'PLAN_FEATURES.CHAT', descKey: 'PLAN_FEATURES.CHAT_DESC', icon: 'pi-comments' },
  'custom-fields': { labelKey: 'PLAN_FEATURES.CUSTOM_FIELDS', descKey: 'PLAN_FEATURES.CUSTOM_FIELDS_DESC', icon: 'pi-list' },
  'bank-job-scheduling': { labelKey: 'PLAN_FEATURES.JOBS', descKey: 'PLAN_FEATURES.JOBS_DESC', icon: 'pi-clock' },
  'offline-counter': { labelKey: 'PLAN_FEATURES.OFFLINE', descKey: 'PLAN_FEATURES.OFFLINE_DESC', icon: 'pi-wifi' },
  'investments': { labelKey: 'PLAN_FEATURES.INVESTMENTS', descKey: 'PLAN_FEATURES.INVESTMENTS_DESC', icon: 'pi-briefcase' },
};

/** Every optional feature, in the order the compare table shows them. */
export const OPTIONAL_PLAN_FEATURES: PlanFeature[] = CONTROLLABLE_FEATURES
  .filter((f) => OPTIONAL_META[f.key])
  .map((f) => ({ key: f.key, ...OPTIONAL_META[f.key] }))
  .sort((a, b) => Object.keys(OPTIONAL_META).indexOf(a.key) - Object.keys(OPTIONAL_META).indexOf(b.key));

export const OPTIONAL_PLAN_FEATURE_KEYS = OPTIONAL_PLAN_FEATURES.map((f) => f.key);

/** The optional features a plan's (or a subscription's) list leaves out.
 * NULL = no list = every feature included. Unknown keys are ignored. */
export function featuresLeftOut(features: string[] | null | undefined): string[] {
  if (!Array.isArray(features)) return [];
  const on = new Set(features);
  return OPTIONAL_PLAN_FEATURE_KEYS.filter((k) => !on.has(k));
}
