/**
 * Every metered API call (see UsageLogEntity/UsageMeterInterceptor) falls
 * into exactly one pricing tier based on its PermissionAction — not its
 * resource. This is deliberate: maintaining a separate price per
 * (resource × action) combination — 17+ resources times 9 actions — would
 * be unmanageable for a Platform Owner to configure and impossible for a
 * tenant to reason about when choosing a plan. Three tiers is few enough
 * to explain in a sales conversation, while still reflecting real
 * backend-cost differences:
 *
 *  - READ: any 'read' action, on any resource. Priced lowest (often
 *    bundled generously or even free up to a high cap) — you should never
 *    be economically discouraged from actually using the dashboards,
 *    reports, and lists this platform provides. Charging full price for
 *    reads would perversely punish engagement with the product.
 *  - WRITE: create/update/delete — the bread-and-butter "doing business"
 *    operations (onboarding a customer, opening an account, editing a
 *    branch). The default/moderate tier.
 *  - WORKFLOW: approve/disburse/reject/export/changepassword — the
 *    compute- and audit-heavy operations: maker-checker decisions (loans,
 *    KYC), report exports, credential resets. These trigger the most
 *    downstream work (audit logging, notifications, sometimes ledger
 *    postings), so they're priced highest.
 *
 * The resource itself (which feature: chat, loans, accounting, tickets...)
 * is preserved in full on every UsageLogEntity row for TRANSPARENCY
 * reporting (the Subscription tab's "usage by feature" breakdown), even
 * though it doesn't change the PRICE — that split (granular reporting,
 * simple pricing) is the whole point of this design.
 */
export type ApiCallTier = 'READ' | 'WRITE' | 'WORKFLOW';

const WORKFLOW_ACTIONS = new Set([
  'approve',
  'disburse',
  'reject',
  'export',
  'changepassword',
]);
const WRITE_ACTIONS = new Set(['create', 'update', 'delete']);

export function classifyAction(action: string): ApiCallTier {
  if (WORKFLOW_ACTIONS.has(action)) return 'WORKFLOW';
  if (WRITE_ACTIONS.has(action)) return 'WRITE';
  return 'READ';
}
