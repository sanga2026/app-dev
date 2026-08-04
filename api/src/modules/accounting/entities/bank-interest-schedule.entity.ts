import { Entity, PrimaryColumn, Column, UpdateDateColumn } from 'typeorm';

// One row per bank = that bank has its own interest-crediting schedule
// configured (active or paused); no row = not scheduled at all, falling
// back to the platform-wide schedule (if any) or manual per-account
// crediting on account-detail. Deliberately NOT a BaseBankingEntity
// (generated id) — bankId itself is the natural, unique key here, same
// singleton-per-owner shape GlobalSettingsService uses for the platform
// tier, just keyed per bank instead of platform-wide.
@Entity('bank_interest_schedules')
export class BankInterestScheduleEntity {
  @PrimaryColumn({ type: 'uuid' })
  bankId: string;

  @Column({ type: 'int' })
  hour: number;

  @Column({ type: 'int' })
  minute: number;

  // Row survives a pause — resuming restores the same time without the
  // admin re-entering it. Cancelling deletes the row entirely instead.
  @Column({ type: 'boolean', default: false })
  isPaused: boolean;

  // ── Job-specific parameters (this job's "signature") — every one below
  // defaults to whatever the job's ORIGINAL hardcoded behavior was, so an
  // already-scheduled bank sees no behavior change until an admin
  // deliberately edits its schedule. See cron-frequency.util.ts for
  // `frequency`'s full rationale. ──
  @Column({ type: 'varchar', length: 20, default: 'DAILY' })
  frequency: string;

  @Column({ type: 'boolean', default: true })
  includeDeposits: boolean;

  @Column({ type: 'boolean', default: true })
  includeLoans: boolean;

  // Opt-IN, default false — crediting can fire daily per account, so an
  // always-on notification would be noisy by default; unlike renewal
  // (a rarer, more consequential event), this one starts silent.
  @Column({ type: 'boolean', default: false })
  notifyOnCredit: boolean;

  @Column({ type: 'uuid', nullable: true })
  createdBy: string | null;

  @Column({ type: 'uuid', nullable: true })
  updatedBy: string | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
