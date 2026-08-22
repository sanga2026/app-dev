import {
  Entity,
  Column,
  Index,
  PrimaryGeneratedColumn,
  CreateDateColumn,
} from 'typeorm';

/**
 * ONE ROW PER BILLABLE API CALL.
 *
 * Populated by UsageMeterInterceptor (a GLOBAL interceptor — see
 * app.module.ts) on every request that PermissionsGuard actually allows
 * through, for every controller in the app. `resource`/`action` are
 * whatever PermissionsGuard itself just resolved (via
 * @RequirePermissions() metadata, or its own URL-based fallback) — the
 * interceptor never re-derives this, so a usage log can never disagree
 * with what the permission matrix already decided.
 *
 * This is what makes "every feature is metered, wherever the DB or API is
 * touched" true without hand-maintaining a counter per feature: chat,
 * tickets, loans, accounting, customers, branches, roles, whatever gets
 * added next — anything gated by PermissionsGuard is automatically
 * counted the moment it exists, no new column or query needed.
 *
 * Deliberately a lean, standalone entity (not extending
 * BaseBankingEntity) — no soft-delete, no version, no
 * created_by/updated_by, since this is an append-only, high-volume ledger
 * rather than a business record. See BankSubscriptionService for how this
 * gets rolled up into a bill, and BillingReminderService/the Subscription
 * tab for how it's surfaced back to bank/branch managers.
 *
 * KNOWN SCALING NOTE: at real production volume this table would need a
 * retention/rollup strategy (e.g. nightly aggregation into a summary
 * table, then pruning raw rows) — same "not a production billing engine
 * yet" caveat that already applies to the charge-estimate math elsewhere
 * in this feature. Fine for this app's current scale.
 */
@Entity('usage_logs')
@Index(['bankId', 'createdAt'])
@Index(['bankId', 'branchId', 'createdAt'])
@Index(['bankId', 'resource', 'action', 'createdAt'])
export class UsageLogEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // Null for platform-level calls (no bank context — e.g. a Platform Owner
  // listing all banks) — those aren't billable to any one tenant.
  @Column({ type: 'uuid', nullable: true })
  bankId: string | null;

  // Null for bank-level staff (no branchId) — still billed to the bank,
  // just not attributable to one specific branch for the drill-down view.
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @Column({ type: 'uuid', nullable: true })
  userId: string | null;

  // Matches the permission-matrix resource keys exactly (e.g. 'customers',
  // 'accounting', 'chat', 'tickets', 'loans') — see require-permissions.decorator.ts.
  @Column({ type: 'varchar', length: 50 })
  resource: string;

  // read | create | update | delete | approve | disburse | reject |
  // changepassword | export — the exact PermissionAction vocabulary
  // already used by the permission matrix (role.entity.ts).
  @Column({ type: 'varchar', length: 20 })
  action: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
