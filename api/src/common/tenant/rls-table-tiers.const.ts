/**
 * Single source of truth for which RLS tier every tenant-shaped table
 * belongs to — shared by the `EnableRls` migration (generates the actual
 * policies from this), `rls-health.service.ts` (boot-time assertion that
 * every Tier A/B/C table really has RLS enabled), and the conformance test
 * suite's coverage check. Keeping one map means the three can never
 * silently drift apart — a new table added here is a one-line change that
 * automatically flows into the next migration, the boot check, and the
 * test.
 *
 * Tier meaning (full rationale in the architecture plan, Phase 2.3):
 *  - A: hard tenant data, bankId NOT NULL, no platform escape hatch at all.
 *       A platform session reaches these only under an active
 *       SupportAccessGrant (which sets app.current_bank_id, never
 *       app.platform_scope alone).
 *  - B: bankId NOT NULL, but the platform legitimately touches this data
 *       for onboarding/billing/support — gets an `app.platform_scope='on'`
 *       escape in addition to the normal bank match.
 *  - C: bankId NULLABLE — shared platform-owned templates every bank must
 *       also be able to read (system roles, reusable account products).
 *       Read policy allows `bankId IS NULL`; write policy does not, so a
 *       tenant can never write a platform-owned row.
 *  - D: global reference data / platform-only registries — no RLS at all.
 *  - F: fire-and-forget telemetry written from paths whose connection
 *       identity isn't guaranteed (see TenantTransactionInterceptor's own
 *       doc comment on why) — no RLS, already app-layer-scoped on read.
 *
 * D and F are listed here too (not just A/B/C) purely so the coverage
 * check has one place to confirm EVERY table with a bankId column has been
 * deliberately classified, not just enabled ones.
 */
export type RlsTier = 'A' | 'B' | 'C' | 'D' | 'F';

export const RLS_TABLE_TIERS: Record<string, RlsTier> = {
  // ── Tier A ──────────────────────────────────────────────────────────
  customers: 'A',
  accounts: 'A',
  transactions: 'A',
  loan_applications: 'A',
  chat_messages: 'A',
  // Chat conversations and members: names and ids only, no message text.
  // Platform support takes part in bank chats, so they are Tier B.
  chat_conversations: 'B',
  chat_conversation_members: 'B',
  // Offline counter entries (see docs/offline-mode.md).
  offline_entries: 'A',
  // Which form each bank prints per document type.
  document_template_defaults: 'A',
  // Which message template each bank sends, and how its messages look.
  message_template_defaults: 'A',
  message_preferences: 'A',
  loan_products: 'A',
  // Denormalized bankId added by AddBankIdToDerivedTables — see that
  // migration's own doc comment.
  loan_audit_logs: 'A',
  loan_settlement_adjustments: 'A',
  loan_terms_change_logs: 'A',
  loan_guarantors: 'A',
  account_nominees: 'A',
  loan_reminder_logs: 'A',
  // The society's own books. Tier A without hesitation: a bank's general
  // ledger is the most sensitive tenant data there is, and the platform has
  // no legitimate standing reason to read one — support access still reaches
  // it under a grant, which is exactly the intended door.
  gl_groups: 'A',
  gl_accounts: 'A',
  journal_entries: 'A',
  journal_lines: 'A',
  ledger_period_closes: 'A',
  voucher_requests: 'A',
  // Who may pass a voucher at a branch. Tier A with the rest of the books:
  // it decides who can move money, so it is as sensitive as the entries.
  voucher_approvers: 'A',
  ledger_adjustments: 'A',
  ledger_adjustment_approvers: 'A',
  // Who a society banks with, and what it holds there. As sensitive as the
  // entries themselves, so Tier A with the rest of the books.
  gl_counterparties: 'A',
  // A branch asking the bank for a head. Tier A with the rest of the
  // books: it names heads, branches and the people who asked.
  gl_head_requests: 'A',
  gl_daily_balances: 'A',
  investments: 'A',
  support_ticket_comments: 'A',

  // ── Tier B ──────────────────────────────────────────────────────────
  branches: 'B',
  support_tickets: 'B',
  bank_subscriptions: 'B',
  branch_subscriptions: 'B',
  subscription_payments: 'B',
  subscription_bills: 'B',
  promotion_redemptions: 'B',
  number_ranges: 'B',
  loan_approval_limits: 'B',
  // Same tier as loan_approval_limits — its KYC twin (see KycApproverEntity).
  kyc_approvers: 'B',
  bank_interest_schedules: 'B',
  bank_deposit_renewal_schedules: 'B',
  branch_interest_schedules: 'B',
  branch_deposit_renewal_schedules: 'B',
  feature_exclusions: 'B',
  // The break-glass grant record itself — administrative/platform
  // plumbing, not raw tenant data, so a platform session may see every
  // bank's grant history unconditionally (app.platform_scope='on').
  support_access_grants: 'B',

  // ── Tier C ──────────────────────────────────────────────────────────
  users: 'C',
  roles: 'C',
  account_products: 'C',
  custom_field_definitions: 'C',
  record_locks: 'C',
  interest_crediting_runs: 'C',
  deposit_renewal_runs: 'C',
  billing_reminder_runs: 'C',
  loan_reminder_runs: 'C',

  // ── Tier D — no RLS ─────────────────────────────────────────────────
  banks: 'D',
  countries: 'D',
  states: 'D',
  towns: 'D',
  villages: 'D',
  taluks: 'D',
  // Bank forms: bankId NULL = standard platform form every bank can read and print.
  document_templates: 'C',
  // Message wording and on/off switches: bankId NULL = from the platform.
  message_templates: 'C',
  message_settings: 'C',
  currencies: 'D',
  document_types: 'D',
  global_settings: 'D',
  // Facts about the installation itself (licence, updates) — docs/on-premise.md.
  installation_state: 'D',
  // Platform-side records of customers (on-premise.md): lifecycle history,
  // issued licences, published office-server releases.
  tenant_lifecycle_events: 'D',
  issued_licences: 'D',
  software_releases: 'D',
  subscription_plans: 'D',
  promotions: 'D',
  // The platform's own chart of accounts. No bankId to scope by -- it is
  // deliberately the SAME rows for every society, which is the entire point
  // of curating it centrally. Tier D alongside reference_list_entries, whose
  // shape it copies.
  gl_catalogue_groups: 'D',
  // Which societies carry which catalogue head. Platform-owned metadata
  // ABOUT the catalogue, not about anybody's books -- which is exactly why
  // it can live here while gl_accounts stays Tier A.
  gl_catalogue_adoptions: 'D',
  gl_catalogue_heads: 'D',
  reference_list_entries: 'D',
  platform_languages: 'D',
  system_messages: 'D',
  // Orphaned table from a pre-existing refactor (no current entity maps to
  // it — see the InitialSchema migration's own note). Not RLS-enabled
  // because nothing reads/writes it; listed here only so the coverage
  // check doesn't flag it as an unclassified bankId table.
  bank_products: 'D',

  // ── Tier F — no RLS (fire-and-forget telemetry) ────────────────────
  usage_logs: 'F',
  system_logs: 'F',
  // Email/SMS waiting to be sent again (no internet) — written by background jobs.
  outbound_messages: 'F',
  // What each message did (sent / waiting / not sent) — also billed.
  message_log: 'F',
  data_audit_logs: 'F',
  // Pages a platform user opened in support view — written outside the
  // request transaction; reads filter by bankId in code.
  support_access_views: 'F',
  access_logs: 'F',
  notifications: 'F',
  sessions: 'F',
  entity_change_logs: 'F',
};

export const TIER_A_TABLES = Object.keys(RLS_TABLE_TIERS).filter((t) => RLS_TABLE_TIERS[t] === 'A');
export const TIER_B_TABLES = Object.keys(RLS_TABLE_TIERS).filter((t) => RLS_TABLE_TIERS[t] === 'B');
export const TIER_C_TABLES = Object.keys(RLS_TABLE_TIERS).filter((t) => RLS_TABLE_TIERS[t] === 'C');
/** Tables that must have RLS enabled — everything except Tier D/F. */
export const RLS_ENABLED_TABLES = [...TIER_A_TABLES, ...TIER_B_TABLES, ...TIER_C_TABLES];
