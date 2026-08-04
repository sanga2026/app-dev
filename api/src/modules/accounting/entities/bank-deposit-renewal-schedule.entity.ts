import { Entity, PrimaryColumn, Column, UpdateDateColumn } from 'typeorm';

// Bank-tier schedule for DepositRenewalService's automatic renewal job — same
// singleton-per-bank shape as BankInterestScheduleEntity (see that file for
// the full rationale). One row per bank that has its own renewal schedule
// configured (active or paused); no row = not scheduled, falling back to the
// platform-wide schedule (if any) or manual per-account renewal on
// account-detail.
@Entity('bank_deposit_renewal_schedules')
export class BankDepositRenewalScheduleEntity {
  @PrimaryColumn({ type: 'uuid' })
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
