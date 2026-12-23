import { Entity, PrimaryColumn, Column, UpdateDateColumn } from 'typeorm';

/** One branch's own schedule for this job (2026-12-23: jobs run per branch). */
@Entity('branch_deposit_renewal_schedules')
export class BranchDepositRenewalScheduleEntity {
  @PrimaryColumn({ type: 'uuid' })
  branchId: string;

  @Column({ type: 'uuid' })
  bankId: string;

  @Column({ type: 'int' })
  hour: number;

  @Column({ type: 'int' })
  minute: number;

  @Column({ type: 'boolean', default: false })
  isPaused: boolean;

  // ── Job-specific parameters — see cron-frequency.util.ts for `frequency`'s
  // rationale, and bank-interest-schedule.entity.ts for the "defaults match
  // original hardcoded behavior" principle. ──
  @Column({ type: 'varchar', length: 20, default: 'DAILY' })
  frequency: string;

  // Opt-OUT, default true — this job already always notified the account's
  // creator on every renewal before this parameter existed; defaulting to
  // true preserves that for every already-scheduled bank.
  @Column({ type: 'boolean', default: true })
  notifyOnRenewal: boolean;

  @Column({ type: 'uuid', nullable: true })
  createdBy: string | null;

  @Column({ type: 'uuid', nullable: true })
  updatedBy: string | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
