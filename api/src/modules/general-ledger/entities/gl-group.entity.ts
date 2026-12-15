import { Entity, Column, Index, Unique } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';

/**
 * The upper half of the chart of accounts: a balance-sheet / P&L heading.
 *
 * Modelled directly on the legacy society's own group master rather than on
 * the RBI Schedule I-XII layout used by scheduled commercial banks — a
 * cooperative credit society's audited statement is the two-column form
 * ("1.SHARE CAPITAL / 2.FUNDS / 3.DEPOSITS / 4.NET PROFIT" against
 * "1.CASH IN HAND / 2.LOANS AND ADVANCE"), and its groups are maintained by
 * the society itself, not fixed by us.
 *
 * Two consequences of copying theirs rather than inventing our own:
 *
 *  - `code` is scoped per `type`, not globally. Their liabilities and income
 *    groups BOTH start at 1, because the audited statement numbers each
 *    column from the top.
 *
 * The group NUMBERS themselves now come from the platform catalogue
 * (GlCatalogueGroupEntity) and are contiguous. They were briefly seeded as
 * 1,2,3,4,12,136,140 on the theory that the society's own group master was
 * non-contiguous; it is not, and it never was. Their scanned index is a HEAD
 * index with no group master in it at all, so 12/136/140 were head numbers
 * that had been mistaken for group numbers -- 136 is their Celebration Fund
 * and 140 their Govt Audit Fee, neither of which is a balance-sheet heading.
 * A number nobody can explain is worse than no number, hence the catalogue.
 *  - Every group carries a Kannada name alongside the English one, because
 *    their statutory print is Kannada and their screens are bilingual.
 */
export enum GlGroupType {
  LIABILITY = 'LIABILITY',
  ASSET = 'ASSET',
  INCOME = 'INCOME',
  EXPENDITURE = 'EXPENDITURE',
}

@Entity('gl_groups')
@Unique('UQ_GL_GROUP_CODE_PER_BANK_TYPE', ['bankId', 'type', 'code'])
export class GlGroupEntity extends BaseBankingEntity {
  @Index()
  @Column({ type: 'uuid' })
  bankId: string;

  @Index()
  @Column({ type: 'varchar', length: 20 })
  type: GlGroupType;

  /** Society-assigned, unique within (bank, type). Not a surrogate key. */
  @Column({ type: 'int' })
  code: number;


  /**
   * Every language this heading is known by: { en: '...', kn: '...',
   * hi: '...' }. The display source of truth, resolved against the viewer's
   * own language exactly as platform reference data is, so a Hindi-speaking
   * user reads a Hindi chart without anybody translating a column into a
   * column.
   *
   * `nameEn`/`nameKn` below are DENORMALISED MIRRORS of names.en / names.kn,
   * not a second source of truth. They exist because the whole reporting
   * layer groups and sorts on a flat scalar column -- day book, trial
   * balance, schedules -- and a jsonb ->> in a GROUP BY would be both slower
   * and harder to read for no gain. Nothing writes them directly: they are
   * set from `names` by GeneralLedgerService.syncNames(), and
   * test-gl-catalogue.mjs asserts they have not drifted.
   */
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  names: Record<string, string>;

  @Column({ type: 'varchar', length: 120 })
  nameEn: string;

  /** Statutory print is Kannada; optional so a bank can adopt the ledger
   *  before its translations are ready, never blocking go-live on wording. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  nameKn: string | null;

  /** Print order on the statement, independent of `code` — their codes are
   *  historical and do not sort into the order the statement reads in. */
  @Column({ type: 'int', default: 0 })
  displayOrder: number;

  /**
   * Seeded groups a bank may rename but not delete, because automatic
   * posting resolves to them by a stable key. Deleting one would leave the
   * posting rules pointing at nothing — which is exactly the failure the
   * Suspense head exists to make visible rather than silent.
   */
  @Column({ type: 'boolean', default: false })
  isSystem: boolean;

  /** Retired groups stay for historical statements; they just stop being
   *  offered for new heads. Never hard-deleted once posted against. */
  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  /** The catalogue group this was adopted from, by its code. Null for a
   *  heading the bank invented. Lets a later catalogue translation reach the
   *  banks already carrying the heading, without touching one they renamed. */
  @Index()
  @Column({ type: 'int', nullable: true })
  catalogueCode: number | null;
}
