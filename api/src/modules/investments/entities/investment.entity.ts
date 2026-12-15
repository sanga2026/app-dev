import { Entity, Column, Index } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';

/**
 * Where the society has placed its own money.
 *
 * Deliberately NOT an account type. Every row in `accounts` belongs to a
 * member — that is what `customerId` means, and it is mandatory. An
 * investment belongs to the society itself and its counterparty is another
 * institution: a term deposit with the district central cooperative bank,
 * a government security, shares held in the apex bank. Forcing one into
 * `accounts` would mean inventing a member for money that has none, and that
 * fictional member would then turn up in customer lists, KYC queues, nominee
 * rules and member schedules.
 *
 * It also sits on the other side of the balance sheet. A member's deposit is
 * a liability — money the society owes. An investment is an asset — money the
 * society holds elsewhere. Their own printed balance sheet shows
 * "4. Investments" on the asset side for exactly this reason.
 */
export enum InstrumentType {
  /** Term deposit placed with another bank — the commonest by far. */
  BANK_DEPOSIT = 'BANK_DEPOSIT',
  GOVERNMENT_SECURITY = 'GOVERNMENT_SECURITY',
  /** Shares held in the apex/district central cooperative bank. */
  INSTITUTIONAL_SHARES = 'INSTITUTIONAL_SHARES',
  MUTUAL_FUND = 'MUTUAL_FUND',
  OTHER = 'OTHER',
}

export enum InvestmentStatus {
  ACTIVE = 'ACTIVE',
  MATURED = 'MATURED',
  /** Encashed before maturity. */
  CLOSED_EARLY = 'CLOSED_EARLY',
}

@Entity('investments')
@Index(['bankId', 'status'])
@Index(['bankId', 'investmentNumber'], { unique: true })
export class InvestmentEntity extends BaseBankingEntity {
  @Column('uuid')
  bankId: string;

  /** Which branch holds the instrument, when the society tracks that. */
  @Column('uuid', { nullable: true })
  branchId: string | null;

  /** Human reference, INV-<FY>-<seq> per bank. */
  @Column({ length: 30 })
  investmentNumber: string;

  @Column({ type: 'varchar', length: 30, default: InstrumentType.BANK_DEPOSIT })
  instrumentType: InstrumentType;

  /** Who holds the society's money — the other bank, the issuer. */
  @Column({ length: 150 })
  counterparty: string;

  /** Their reference: the FD receipt number, the certificate number. */
  // Explicit type: TypeORM cannot infer a column type from a `string | null`
  // union and falls back to Object, which Postgres rejects at boot.
  @Column({ type: 'varchar', length: 60, nullable: true })
  instrumentReference: string | null;

  @Column('decimal', { precision: 18, scale: 2 })
  principal: number;

  @Column('decimal', { precision: 6, scale: 3, default: 0 })
  interestRate: number;

  @Column({ type: 'date' })
  investedOn: string;

  @Column({ type: 'date', nullable: true })
  maturityDate: string | null;

  /**
   * Interest actually received so far — not accrued.
   *
   * Their P&L reads "Interest Received", which is a cash-basis line, so this
   * counts money that has arrived rather than money that is owed. If the
   * society later moves to an accrual basis this is where the two would need
   * separating.
   */
  @Column('decimal', { precision: 18, scale: 2, default: 0 })
  interestReceived: number;

  @Column({ type: 'varchar', length: 20, default: InvestmentStatus.ACTIVE })
  status: InvestmentStatus;

  /** What the society got back when it ended — principal plus any premium. */
  @Column('decimal', { precision: 18, scale: 2, nullable: true })
  closedAmount: number | null;

  @Column({ type: 'date', nullable: true })
  closedOn: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;
}
