import { Entity, Column, ManyToOne, JoinColumn, Index } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { AccountEntity } from './account.entity';

/**
 * A person nominated to receive this account's proceeds on the holder's
 * death — the statutory Banking Companies (Nomination) Rules, 1985
 * requirement every deposit/share account needs (see
 * NOMINEE_REQUIRED_ACCOUNT_TYPES in deposit-interest.util.ts). Mirrors
 * LoanGuarantorEntity's own shape almost exactly (same name/phone fields and
 * validation), with `relationship` in place of `guaranteedAmount` — a
 * nominee has no "share" to sum to a total the way a guarantor's coverage
 * does, so there's no cross-row arithmetic constraint here, only the
 * per-account "at least one nominee" rule enforced in AccountsService.
 *
 * Multiple rows per account are allowed (a holder can name more than one
 * nominee) — full-replace on every edit (delete existing rows, insert the
 * new set), same as guarantors, since the list is always small and always
 * resubmitted whole from the UI.
 *
 * AccountEntity's own legacy `nomineeName`/`nomineeRelationship`/
 * `nomineeRegistered` scalar columns are left untouched for any
 * pre-existing account created before this table existed — AccountsService
 * never writes them for a NEW account anymore (see create()'s own comment),
 * and reads synthesize a single legacy row from them only when this table
 * has zero rows for that account, so old accounts still show their nominee
 * without a data migration.
 */
@Entity('account_nominees')
export class AccountNomineeEntity extends BaseBankingEntity {
  // Denormalized from account.bankId — Tier A RLS needs bankId directly on
  // the row (see rls-table-tiers.const.ts's own doc comment on derived
  // tables), same pattern as LoanGuarantorEntity.
  @Index()
  @Column({ type: 'uuid', nullable: false })
  bankId: string;

  @Index()
  @Column({ type: 'uuid', nullable: false })
  branchId: string;

  @Index()
  @Column({ type: 'uuid', nullable: false })
  accountId: string;

  @ManyToOne(() => AccountEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'accountId' })
  account: AccountEntity;

  @Column({ type: 'varchar', length: 100 })
  firstName: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  middleName: string | null;

  @Column({ type: 'varchar', length: 100 })
  lastName: string;

  /**
   * This person's name in the society's own script, keyed by language.
   *
   * The Latin columns above are NOT replaced — they are what search matches
   * and what a claim form or a legal notice carries. See the member's own
   * CustomerEntity.localizedNames for the full reasoning; the shape is
   * identical so one sanitizer serves both.
   */
  @Column({ type: 'jsonb', nullable: true })
  localizedNames: Record<string, Record<string, string>> | null;


  // Optional — same rationale as LoanGuarantorEntity.phoneNumber: best-effort
  // contact detail, no independent KYC step for a nominee (they're not a
  // customer).
  @Column({ type: 'varchar', length: 20, nullable: true })
  phoneNumber: string | null;

  // Free text (SPOUSE, SON, DAUGHTER, ...) — same convention the legacy
  // single-nominee column used (never a DB enum), mandatory here (unlike
  // the legacy column, which was accepted but never actually enforced).
  @Column({ type: 'varchar', length: 30 })
  relationship: string;

  // This ONE nominee's share of the account's proceeds, as a percentage —
  // the direct counterpart of LoanGuarantorEntity.guaranteedAmount, with the
  // same cross-row rule: every nominee's share on one account must sum to
  // exactly 100 (enforced at creation and every later edit — see
  // AccountsService.create()/updateNominees()), so the whole balance is
  // always demonstrably allocated across however many people are named.
  @Column({
    type: 'numeric',
    precision: 5,
    scale: 2,
    transformer: { to: (v: any) => v, from: (v: any) => parseFloat(v) },
  })
  sharePercentage: number;
}
