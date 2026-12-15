import { Entity, Column, ManyToOne, JoinColumn, Index, BeforeInsert } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { AccountEntity } from './account.entity';
import { BankEntity } from '../../banks/entities/bank.entity';

export enum TransactionChannel {
  BRANCH = 'BRANCH',
  ATM = 'ATM',
  ONLINE = 'ONLINE',
  MOBILE = 'MOBILE',
  NEFT = 'NEFT',
  RTGS = 'RTGS',
  IMPS = 'IMPS',
  UPI = 'UPI',
  SYSTEM = 'SYSTEM', // interest posting, auto-sweeps, batch jobs, etc.
}

// Composite, not a plain @Index() on accountId alone — every transaction
// list query filters by accountId (or a join down to it) AND orders by
// createdAt DESC, so this one index serves both the filter and the sort
// instead of needing a separate sort step. Confirmed via load-testing on a
// synthetic 150k+ row dataset: a single account with 50k+ transactions took
// 21ms per statement page under the old bankId-only index (a full scan of
// that account's rows, re-sorted every time) — this makes it an index-only
// range scan instead.
@Index(['accountId', 'createdAt'])
// Plain createdAt index — separate from the composite above because the
// platform-wide "all transactions" view (AccountsService.
// getAllTransactionsGlobal() with no bankId filter, a Platform Owner's default)
// orders by createdAt with no accountId/bankId predicate at all; an
// (accountId, createdAt) or (bankId, createdAt) composite can't serve an
// ORDER BY that spans every account/bank without still sorting. Confirmed
// via EXPLAIN ANALYZE on 150k+ rows: this exact query previously spilled to
// an 11MB on-disk sort (144ms) with no index at all to avoid it.
@Index(['createdAt'])
// Statements and the date filters on reports read in VALUE-DATE order, so an
// entry made today for 1 March (a back-dated working day, a cheque with a
// value date) sits on 1 March, not at the top of the list. Every posting
// path sets valueDate; the 2026-11 migration filled it in for older rows.
@Index('IDX_transactions_account_value_date', ['accountId', 'valueDate', 'createdAt'])
@Index('IDX_transactions_bank_value_date', ['bankId', 'valueDate'])
@Entity('transactions')
export class TransactionEntity extends BaseBankingEntity {
  @Index()
  @Column({ type: 'uuid' })
  bankId: string;

  @ManyToOne(() => BankEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'bankId' })
  bank: BankEntity;

  @Column({ type: 'uuid' })
  accountId: string;

  @ManyToOne(() => AccountEntity, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'accountId' })
  account: AccountEntity;

  // Human-readable numeric reference for tellers/customers ("Transaction ID"
  // in the UI) — the UUID id is still the real primary key, this is purely
  // for display/lookup. Generated from the bank's TRANSACTION number range if
  // one is configured, else a timestamp-based numeric fallback (see
  // AccountsService.postTransaction) so posting a transaction never hard-fails
  // just because nobody set up that sequence yet.
  @Index()
  @Column({ type: 'varchar', length: 30, nullable: true })
  transactionNumber: string | null;

  @Column({ type: 'varchar', length: 10 })
  type: string; // DEBIT or CREDIT

  @Column({
    type: 'numeric',
    precision: 15,
    scale: 2,
    transformer: { to: (v: any) => v, from: (v: any) => parseFloat(v) },
  })
  amount: number;

  @Column({
    type: 'numeric',
    precision: 15,
    scale: 2,
    transformer: { to: (v: any) => v, from: (v: any) => parseFloat(v) },
  })
  runningBalanceSnapshot: number;

  @Column({ type: 'varchar', length: 100, nullable: true })
  reference: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  note: string | null;

  // Which rail the transaction came through — teller entries default to
  // BRANCH, but this is what lets reporting distinguish NEFT/RTGS/UPI/ATM
  // activity instead of everything looking like a generic branch posting.
  @Index()
  @Column({
    type: 'enum',
    enum: TransactionChannel,
    default: TransactionChannel.BRANCH,
  })
  channel: TransactionChannel;

  // The accounting date the funds actually become effective — normally same
  // as createdAt's date, but cheque/NEFT clearing can post today with a
  // value date of T+1/T+2. Distinct from createdAt (the immutable audit
  // timestamp of when the row was written).
  @Column({ type: 'date', nullable: true })
  valueDate: Date | null;

  // Only ever set on a loan repayment/settlement DEBIT (see
  // MakerCheckerService.recordRepayment()/settleLoan(), which already compute
  // this split in-memory to decide the interest-first/principal-second
  // allocation, but previously discarded it once the transaction was
  // written). Null on every other transaction type — including loan
  // repayments recorded BEFORE this column existed, which the Loan Interest
  // Certificate report must show as "not available", never a fabricated 0.
  @Column({
    type: 'numeric',
    precision: 15,
    scale: 2,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v === null ? null : parseFloat(v)),
    },
  })
  interestComponent: number | null;

  @Column({
    type: 'numeric',
    precision: 15,
    scale: 2,
    nullable: true,
    transformer: {
      to: (v: any) => v,
      from: (v: any) => (v === null ? null : parseFloat(v)),
    },
  })
  principalComponent: number | null;

  // ── Reversal (see AccountsService.reverseTransaction()'s own doc comment
  // for the full design) — an append-only undo, never a delete/mutation of
  // the original row: the original stays exactly as posted (reversed=true is
  // just a flag), and the reversal itself is a brand-new opposite-direction
  // transaction, so the ledger always shows both the mistake AND its
  // correction, never erasing either.
  @Column({ type: 'boolean', default: false })
  reversed: boolean;

  // Set ONLY on the reversal transaction itself, pointing back at the
  // original it undoes — null on every ordinary transaction, including the
  // original once it's been reversed (that one is marked via `reversed`
  // above instead, not this column).
  @Column({ type: 'uuid', nullable: true })
  reversalOfTransactionId: string | null;

  @ManyToOne(() => TransactionEntity, { nullable: true })
  @JoinColumn({ name: 'reversalOfTransactionId' })
  reversalOf: TransactionEntity | null;

  // Mandatory free-text reason, captured only on the reversal transaction —
  // required at the service layer (see reverseTransaction()) so a reversal
  // always carries a human-readable "why", not just the fact that it happened.
  @Column({ type: 'varchar', length: 255, nullable: true })
  reversalReason: string | null;

  /**
   * The real moment this row was written, strictly increasing within the
   * process. Left to the database, created_at is the TRANSACTION's start
   * time, so every row one request writes (an interest credit, the
   * withdrawal it preceded, a reversal) shared one timestamp and a
   * statement could not tell their order — which a back-dated entry, whose
   * interest is unwound and recalculated in the same request, depends on.
   * A caller that sets createdAt itself keeps its value.
   */
  @BeforeInsert()
  stampInsertTime() {
    if (this.createdAt) return;
    const now = Date.now();
    lastInsertMs = now > lastInsertMs ? now : lastInsertMs + 1;
    this.createdAt = new Date(lastInsertMs);
  }
}

let lastInsertMs = 0;
