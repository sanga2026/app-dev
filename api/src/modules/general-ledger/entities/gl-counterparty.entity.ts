import { Entity, Column, Index, Unique } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';

/** What kind of institution this is. Their chart holds both. */
export enum CounterpartyType {
  /** A commercial or grameen bank — ICICI, Axis, KVG, BDCC. */
  BANK = 'BANK',
  /** Another co-operative credit society they deal with. */
  SOCIETY = 'SOCIETY',
}

/**
 * Every role a head can play in a relationship with one institution.
 *
 * Read straight off their own chart, which opens up to five heads per
 * counterparty and names them consistently every time:
 *
 *   BALANCE   55  KVG Bank Mudalagi C.D          — what we hold at them
 *   DEPOSIT   75  Shri Mahalaxmi Deposit         — placed with them
 *   SHARE     80  Share Deposit Shri Mahalaxmi   — shares held in them
 *   INTEREST 173  Interest Received — Mahalaxmi  — what they pay us
 *   LOAN     150  Bhagyalaxmi Deposit Loan       — borrowed from them
 */
export enum CounterpartyHeadRole {
  BALANCE = 'BALANCE',
  DEPOSIT = 'DEPOSIT',
  SHARE = 'SHARE',
  INTEREST = 'INTEREST',
  LOAN = 'LOAN',
}

/**
 * A bank or society this society deals with, recorded once.
 *
 * Fifty-nine of their hundred and fifty-one ledger heads exist only because
 * of fifteen relationships: each one opens a balance, a deposit, a
 * shareholding, the interest it earns and sometimes a loan, and every one of
 * those was hand-made and hand-named. Recording the institution once and
 * letting the heads hang off it turns fifty-nine hand-made heads into fifteen
 * records, and makes "what is our whole position with Mahalaxmi" a question
 * the ledger can answer instead of one someone answers with a pen.
 *
 * The heads stay real heads — this is an attribute on them, not a replacement
 * for them — so every report, schedule and posting rule works unchanged.
 */
@Entity('gl_counterparties')
@Unique('UQ_GL_COUNTERPARTY_NAME_PER_BANK', ['bankId', 'name'])
export class GlCounterpartyEntity extends BaseBankingEntity {
  @Index()
  @Column({ type: 'uuid' })
  bankId: string;

  /** As it should read on a statement, in full. */
  @Column({ type: 'varchar', length: 150 })
  name: string;

  /** What the generated head names are built from, so they stay readable in
   *  a fixed-width day book: "Shri Mahalaxmi" rather than the full legal
   *  name with its town and suffix. */
  @Column({ type: 'varchar', length: 60 })
  shortName: string;

  @Column({ type: 'varchar', length: 20, default: CounterpartyType.SOCIETY })
  type: CounterpartyType;

  /** Their own convention distinguishes a savings balance from a current
   *  one in the head's name, so the generated BALANCE head follows it. */
  @Column({ type: 'varchar', length: 4, default: 'S.B' })
  balanceKind: string;

  /** Branch or place, when the same society name appears twice — Mudalagi
   *  and Hallur, in their chart. Part of the generated name when set. */
  @Column({ type: 'varchar', length: 60, nullable: true })
  place: string | null;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;
}
