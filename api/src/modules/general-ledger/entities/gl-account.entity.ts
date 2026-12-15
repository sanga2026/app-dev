import { Entity, Column, Index, Unique, ManyToOne, JoinColumn } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { GlGroupEntity } from './gl-group.entity';

/**
 * How a ledger head gets its balance.
 *
 * CONTROL heads are the ones that make a general ledger worth having: their
 * balance must always equal the sum of the customer accounts beneath them,
 * and the reconciliation report exists to prove it every day. The legacy
 * system's "Check All Schedule" is exactly this comparison — Cbal (the
 * ledger) against Kbal (the members) — and the whole design turns on one
 * observation from it: their `Typ` column is the PRODUCT TYPE code. Type 62
 * is "Vehicle Loan" both on the loan-opening screen and in the ledger. So a
 * control head is identified by the account type it stands for, and our
 * existing account-type enum already supplies the lower half of the chart.
 */
export enum GlAccountKind {
  /** Balance = sum of customer accounts of `controlAccountType`. */
  CONTROL = 'CONTROL',
  /** Physical cash at the branch till. Moved by every CASH-channel posting. */
  CASH = 'CASH',
  /** Ordinary head posted to directly — income, expenditure, funds, reserves. */
  STANDARD = 'STANDARD',
  /**
   * Where an entry goes when its head cannot be resolved. Never chosen by a
   * human. Its whole purpose is that an unresolvable posting still balances
   * and still shows up, instead of being dropped and quietly unbalancing the
   * books — the one failure mode a ledger must not have.
   */
  SUSPENSE = 'SUSPENSE',
}

@Entity('gl_accounts')
@Unique('UQ_GL_ACCOUNT_CODE_PER_BANK', ['bankId', 'code'])
export class GlAccountEntity extends BaseBankingEntity {
  @Index()
  @Column({ type: 'uuid' })
  bankId: string;

  @Index()
  @Column({ type: 'uuid' })
  groupId: string;

  @ManyToOne(() => GlGroupEntity, { nullable: false })
  @JoinColumn({ name: 'groupId' })
  group: GlGroupEntity;

  /** Society-assigned head number, unique within the bank. Printed on the
   *  Day Book as "Ledg. Code", so it is a real identifier staff read. */
  @Column({ type: 'int' })
  code: number;


  /**
   * Every language this head is known by: { en: '...', kn: '...',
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

  @Column({ type: 'varchar', length: 150 })
  nameEn: string;

  @Column({ type: 'varchar', length: 250, nullable: true })
  nameKn: string | null;

  @Column({ type: 'varchar', length: 20, default: GlAccountKind.STANDARD })
  kind: GlAccountKind;

  /**
   * For CONTROL heads: the customer account type whose balances roll up here
   * (AccountType enum value, e.g. 'SAVINGS', 'GOLD_LOAN'). Deliberately the
   * TYPE and not a product id — a bank may run several savings products that
   * all belong on one "Savings Bank A/c" balance-sheet line, which is
   * precisely how the legacy statement reads.
   */
  @Index()
  @Column({ type: 'varchar', length: 40, nullable: true })
  controlAccountType: string | null;

  /**
   * Optional narrowing of the above to ONE product, for a society that wants
   * its own named scheme on its own line — their "Mallikarjun Cash
   * Certificate" sits on the balance sheet separately from "Fixed Deposit
   * A/c" even though both are term deposits.
   */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  controlProductId: string | null;

  /** Seeded heads that posting rules resolve to by key; renameable, not
   *  deletable. See GlGroupEntity.isSystem for the same reasoning. */
  @Column({ type: 'boolean', default: false })
  isSystem: boolean;

  /**
   * Stable identifier for the heads automatic posting must find — e.g.
   * 'LOAN_PROCESSING_FEE', 'INTEREST_ON_DEPOSITS', 'CASH_IN_HAND',
   * 'SUSPENSE'. Lets a bank rename a head freely in either language without
   * breaking a single posting rule, which a name- or code-based lookup could
   * not survive.
   */
  @Index()
  @Column({ type: 'varchar', length: 60, nullable: true })
  systemKey: string | null;

  /**
   * The institution this head belongs to, when it exists only because of a
   * relationship — the balance held at a bank, the deposit placed with a
   * society, the shares in it, the interest it pays.
   *
   * An attribute, not a different kind of head: everything that reads the
   * chart carries on unchanged, and the ledger gains the ability to answer
   * "what is our whole position with this institution" by grouping on it.
   */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  counterpartyId: string | null;

  /** Which of that relationship's roles this head plays — see
   *  CounterpartyHeadRole. Null for an ordinary head. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  counterpartyRole: string | null;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  /** The catalogue head this was adopted from, by its code -- which for an
   *  adopted head equals `code`, since the platform band is handed down
   *  unchanged. Null for a head the bank invented above the band. */
  @Index()
  @Column({ type: 'int', nullable: true })
  catalogueCode: number | null;
}
