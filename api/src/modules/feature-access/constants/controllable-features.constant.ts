/**
 * The fixed, curated catalog of features a Platform Owner can exclude a
 * specific bank (and, by inheritance, every branch under it — a branch
 * user's requests carry the same bankId, so an exclusion applies uniformly
 * regardless of which branch made the call) from — see
 * FeatureAccessService/PermissionsGuard for enforcement.
 *
 * Deliberately NOT every resource in the permission matrix. Only
 * non-core, non-compliance features are listed here on purpose:
 *  - Chat, Notifications, Custom Fields: genuinely optional conveniences —
 *    a tenant can run real banking operations without any of them.
 *
 * Explicitly EXCLUDED from this catalog and NOT excludable at all:
 *  - Loans/accounting/customers/accounts/users/roles/branches — core
 *    banking + compliance flows (maker-checker approvals, KYC, ledger
 *    entries). Silently switching one of these off for a tenant risks a
 *    real compliance/audit gap, not just a missing convenience — if a
 *    legacy/budget tenant genuinely needs a narrower feature set than
 *    this, that's a product/compliance decision for a human to make
 *    explicitly, not a self-service platform toggle.
 *  - Support Tickets — this is a tenant's own channel to reach platform
 *    support; excluding it would cut off the exact escape hatch a
 *    lower-tier tenant is most likely to need.
 *
 * Adding a new entry here is a deliberate, reviewed decision — this list
 * is not meant to grow by default just because a new feature ships.
 */
export interface ControllableFeature {
  /** Matches the PBAC `resource` string the feature's routes are gated by
   * — see PermissionsGuard's exclusion check. */
  key: string;
  /** i18n key for the admin UI label. */
  labelKey: string;
  descriptionKey: string;
}

export const CONTROLLABLE_FEATURES: ControllableFeature[] = [
  {
    key: 'chat',
    labelKey: 'FEATURE_ACCESS.FEATURES.CHAT',
    descriptionKey: 'FEATURE_ACCESS.FEATURES.CHAT_DESC',
  },
  {
    key: 'notifications',
    labelKey: 'FEATURE_ACCESS.FEATURES.NOTIFICATIONS',
    descriptionKey: 'FEATURE_ACCESS.FEATURES.NOTIFICATIONS_DESC',
  },
  {
    key: 'custom-fields',
    labelKey: 'FEATURE_ACCESS.FEATURES.CUSTOM_FIELDS',
    descriptionKey: 'FEATURE_ACCESS.FEATURES.CUSTOM_FIELDS_DESC',
  },
  // Bank-level interest-crediting SCHEDULING specifically (not the manual
  // per-account "Calculate & Apply Interest" fallback on account-detail,
  // which is deliberately always available regardless of this flag — see
  // accounts.controller.ts's applyInterest()). A bank excluded here can
  // still have interest credited for them via the platform-wide schedule
  // or manual staff action; they just can't create/resume their own
  // bank-scoped job (viewing the page, run history, and pausing/cancelling
  // an already-scheduled job all stay available).
  //
  // Deliberately NOT reusing 'system-jobs' (the PBAC resource the System
  // Jobs page and all its routes are gated by) here, unlike chat/
  // notifications/custom-fields above. Those three are pure on/off — the
  // whole feature disappears when excluded, so sharing the PBAC resource
  // string is correct (PermissionsGuard's exclusion check denies every
  // route on that resource in one shot). System Jobs needs a PARTIAL
  // block (create/resume only) — reusing 'system-jobs' here made
  // PermissionsGuard 403 the read/pause/cancel routes too, which broke
  // the page entirely for an excluded Bank Admin instead of showing the
  // in-page "not available" message. Enforcement for this key is manual
  // (see InterestCreditingService.assertBankFeatureAvailable()), not
  // PermissionsGuard's automatic resource-wide block.
  {
    key: 'bank-job-scheduling',
    labelKey: 'FEATURE_ACCESS.FEATURES.SYSTEM_JOBS',
    descriptionKey: 'FEATURE_ACCESS.FEATURES.SYSTEM_JOBS_DESC',
  },
  // None of these three is a page/route — they're outbound side-effects of
  // other actions (currently: new-account welcome-message delivery, see
  // UsersService.deliverNewAccountCredentials()). Same "manually checked at
  // the point of the action, not PermissionsGuard-blocked" enforcement
  // shape as 'bank-job-scheduling' above, not the "whole feature vanishes"
  // shape chat/notifications/custom-fields use. Each also has an
  // independent platform-wide master switch (Global Settings —
  // EMAIL_NOTIFICATIONS_ENABLED/SMS_NOTIFICATIONS_ENABLED/
  // WHATSAPP_NOTIFICATIONS_ENABLED) checked first — these per-bank entries
  // layer a narrower, single-tenant exclusion on top of that.
  {
    key: 'email-notifications',
    labelKey: 'FEATURE_ACCESS.FEATURES.EMAIL_NOTIFICATIONS',
    descriptionKey: 'FEATURE_ACCESS.FEATURES.EMAIL_NOTIFICATIONS_DESC',
  },
  {
    key: 'sms-notifications',
    labelKey: 'FEATURE_ACCESS.FEATURES.SMS_NOTIFICATIONS',
    descriptionKey: 'FEATURE_ACCESS.FEATURES.SMS_NOTIFICATIONS_DESC',
  },
  {
    key: 'whatsapp-notifications',
    labelKey: 'FEATURE_ACCESS.FEATURES.WHATSAPP_NOTIFICATIONS',
    descriptionKey: 'FEATURE_ACCESS.FEATURES.WHATSAPP_NOTIFICATIONS_DESC',
  },
  // Taking deposits, pigmy collections and loan repayments on a PC with no
  // internet, sent in when the connection returns (docs/offline-mode.md).
  // Not a PBAC resource: checked by OfflineSyncService itself, and the
  // portal hides the counter when excluded.
  {
    key: 'offline-counter',
    labelKey: 'FEATURE_ACCESS.FEATURES.OFFLINE_COUNTER',
    descriptionKey: 'FEATURE_ACCESS.FEATURES.OFFLINE_COUNTER_DESC',
  },
  // The bank's own investments register (FDs with other banks, bonds).
  // Same key as its PBAC resource, so PermissionsGuard blocks every route
  // and the sidebar hides the page when it is off.
  {
    key: 'investments',
    labelKey: 'FEATURE_ACCESS.FEATURES.INVESTMENTS',
    descriptionKey: 'FEATURE_ACCESS.FEATURES.INVESTMENTS_DESC',
  },
];

export const CONTROLLABLE_FEATURE_KEYS = new Set(
  CONTROLLABLE_FEATURES.map((f) => f.key),
);
