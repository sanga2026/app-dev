import {
  Entity, Column, PrimaryGeneratedColumn, CreateDateColumn, UpdateDateColumn,
  ManyToOne, JoinColumn, Index, Unique,
} from 'typeorm';
import { UserEntity } from '../../users/entities/user.entity';
import { GlGroupType } from './gl-group.entity';

/**
 * A balance-sheet / P&L heading the PLATFORM ships, for every bank to reuse.
 *
 * Groups are the part of a chart of accounts that is genuinely common across
 * cooperative credit societies: every one of them has Share Capital, Funds,
 * Deposits and Loans & Advances, because the statutory audited statement has
 * those headings. There is no reason for each new society to retype them, and
 * a good reason not to — a group typed by hand at one bank and differently at
 * the next makes the platform's own cross-bank reporting meaningless.
 *
 * So the shape is: the platform curates the catalogue, a bank ADOPTS from it
 * into its own `gl_groups`, and anything genuinely local ("Shri Mahalaxmi
 * Deposit") the bank creates for itself above the reserved code band.
 *
 * Platform-global: no `bankId`, and therefore Tier D (no RLS) alongside
 * `reference_list_entries` and `platform_languages`, which it deliberately
 * mirrors — including `names` as a language map rather than fixed En/Kn
 * columns, so adding a platform language never needs a migration here.
 */
@Entity('gl_catalogue_groups')
@Unique('UQ_GL_CAT_GROUP_TYPE_CODE', ['type', 'code'])
export class GlCatalogueGroupEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'varchar', length: 20 })
  type: GlGroupType;

  /**
   * Reserved platform code, unique within `type`. Contiguous from 1 by
   * deliberate policy: these are OUR numbers, curated in one place, so there
   * is no historical accident to preserve and every gap would be a question
   * somebody has to ask. A bank's own groups start above the reserved band.
   */
  @Column({ type: 'int' })
  code: number;

  /**
   * Map of platform-language code -> name, e.g. { en: 'Deposits',
   * kn: 'ಠೇವಣಿಗಳು', hi: 'जमा' }. Always carries the platform default
   * language's key (service-enforced); every other language is optional so a
   * new heading is never blocked on being translated everywhere first.
   */
  @Column({ type: 'jsonb' })
  names: Record<string, string>;

  /** Print order on the statement, independent of `code`. */
  @Column({ type: 'int', name: 'display_order', default: 0 })
  displayOrder: number;

  /**
   * Groups automatic posting resolves to. A bank that adopts one may rename
   * it in any language but never delete it, and the platform may not retire
   * it out from under the banks already carrying it.
   */
  @Column({ type: 'boolean', name: 'is_protected', default: false })
  isProtected: boolean;

  /** Retired headings stay for the banks already using them; they simply
   *  stop being offered for adoption. */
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
