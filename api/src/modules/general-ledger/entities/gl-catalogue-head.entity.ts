import {
  Entity, Column, PrimaryGeneratedColumn, CreateDateColumn, UpdateDateColumn,
  ManyToOne, JoinColumn, Index, Unique,
} from 'typeorm';
import { UserEntity } from '../../users/entities/user.entity';
import { GlGroupType } from './gl-group.entity';
import { GlAccountKind } from './gl-account.entity';

/**
 * A ledger head the PLATFORM ships, for every bank to reuse.
 *
 * The division of labour this exists to create:
 *
 *   platform  — the heads every credit society has, because the law and the
 *               product set give them no choice: Cash in Hand, Savings Bank
 *               A/c, Statutory Reserve Fund, Interest Paid on Deposits.
 *   bank      — the heads that are theirs alone, because they invented the
 *               scheme: "Shri Mahalaxmi Deposit", "Mallikarjun Cash
 *               Certificate". Created above the reserved code band.
 *
 * Codes 1..GL_PLATFORM_RESERVED_MAX belong to the platform and are handed
 * down identically to every bank, so a head number means the same thing in
 * every society we run — which is what makes cross-bank supervision, a
 * shared chart import, and our own support answerable at all. A bank
 * numbering its own heads into that band would collide with the next head we
 * ship, so the band is enforced, not merely suggested.
 *
 * Platform-global, Tier D, language map — see GlCatalogueGroupEntity.
 */
@Entity('gl_catalogue_heads')
@Unique('UQ_GL_CAT_HEAD_CODE', ['code'])
export class GlCatalogueHeadEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Which catalogue group this sits under, by that group's own (type, code)
   *  — a natural key rather than a uuid so the seed stays readable and an
   *  export/import of the catalogue survives a different database. */
  @Index()
  @Column({ type: 'varchar', length: 20, name: 'group_type' })
  groupType: GlGroupType;

  @Column({ type: 'int', name: 'group_code' })
  groupCode: number;

  /** Reserved platform head number, unique across the whole catalogue —
   *  head numbers are not scoped by group, because staff read and quote them
   *  bare ("post it to 13"). */
  @Column({ type: 'int' })
  code: number;

  /** Language map — see GlCatalogueGroupEntity.names. */
  @Column({ type: 'jsonb' })
  names: Record<string, string>;

  @Column({ type: 'varchar', length: 20, default: GlAccountKind.STANDARD })
  kind: GlAccountKind;

  /**
   * Carried onto the bank's head at adoption. This is the whole reason a
   * catalogue head is worth more than a row of text: it arrives already
   * wired, so the bank's Savings Bank A/c control head is rolling up savings
   * balances from the moment it is adopted, with nobody having to know that
   * it should.
   */
  @Index()
  @Column({ type: 'varchar', length: 40, nullable: true, name: 'control_account_type' })
  controlAccountType: string | null;

  /** Stable key automatic posting resolves by — never the code, never the
   *  name. See GlAccountEntity.systemKey. */
  @Index()
  @Column({ type: 'varchar', length: 60, nullable: true, name: 'system_key' })
  systemKey: string | null;

  @Column({ type: 'int', name: 'display_order', default: 0 })
  displayOrder: number;

  /** Heads the books cannot work without (Cash in Hand, Suspense). Adopted
   *  by every bank automatically and never withdrawable. */
  @Column({ type: 'boolean', name: 'is_protected', default: false })
  isProtected: boolean;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  @Column({ type: 'uuid', nullable: true, name: 'created_by' })
  createdBy: string;

  @Column({ type: 'uuid', nullable: true, name: 'updated_by' })
  updatedBy: string;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'created_by' })
  creator: UserEntity;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'updated_by' })
  updater: UserEntity;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
