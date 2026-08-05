import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  Index,
} from 'typeorm';

/**
 * "Bank X is excluded from Feature Y" — one row per exclusion. Deliberately
 * a lean standalone table (not extending BaseBankingEntity) matching
 * UsageLogEntity's precedent for lightweight, high-cardinality rows that
 * don't need soft-delete/versioning: an exclusion either exists or it
 * doesn't, there's no "edit" state, only add/remove (see
 * FeatureAccessController — exclude/include, not update).
 *
 * `featureKey` is the same string as the underlying PBAC `resource` the
 * feature's routes are gated by (e.g. 'chat', 'notifications',
 * 'custom-fields') — one source of truth, no separate mapping table. See
 * CONTROLLABLE_FEATURES in controllable-features.constant.ts for the fixed
 * catalog of which resources are actually excludable (a hardcoded, curated
 * list — not every resource in the app is safe to switch off per tenant;
 * core banking/compliance flows like loans, accounting, and KYC are
 * deliberately never in that list).
 */
@Entity('feature_exclusions')
@Index(['featureKey', 'bankId'], { unique: true })
export class FeatureExclusionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 50 })
  featureKey: string;

  @Column({ type: 'uuid' })
  bankId: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'uuid', nullable: true })
  createdBy: string | null;
}
