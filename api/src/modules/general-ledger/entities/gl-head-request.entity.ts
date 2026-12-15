import { Entity, Column, ManyToOne, JoinColumn, Index } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { UserEntity } from '../../users/entities/user.entity';
import { GlAccountKind } from './gl-account.entity';
import { GlGroupEntity } from './gl-group.entity';

export enum GlHeadRequestStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  /** Withdrawn by whoever raised it, before anyone acted on it. */
  CANCELLED = 'CANCELLED',
}

/**
 * A branch asking the bank for a ledger head it needs.
 *
 * The chart belongs to the society, not to a branch: `gl_accounts` carries a
 * bankId and no branchId, so a head added at one branch appears in every
 * branch and on the consolidated statement. That is why a branch cannot
 * create one. But the person who discovers a head is missing is almost always
 * at the counter, not at head office, and leaving them with nothing to do but
 * telephone somebody was the real cost of that rule.
 *
 * So this is the missing half: the branch describes the head it needs and
 * why; the bank decides, and — this is the point — the bank still assigns the
 * NUMBER. Numbering is bank policy (see the reserved band), and a request
 * that carried its own code would be a branch setting bank policy by the back
 * door.
 *
 * Deliberately NOT a `gl_accounts` row with a status column, for the same
 * reason a voucher request is not a journal entry: the chart is read by every
 * report, every dropdown and every posting rule without asking whether each
 * row counts. A proposed head living there would need every one of those to
 * remember to filter it out, and the one that forgets posts real money to a
 * head nobody approved.
 */
@Entity('gl_head_requests')
@Index(['bankId', 'status'])
@Index(['bankId', 'requestNumber'], { unique: true })
export class GlHeadRequestEntity extends BaseBankingEntity {
  @Index()
  @Column('uuid')
  bankId: string;

  /** The branch that asked. Never null in practice — a bank-level user with
   *  manageChart would simply create the head — but nullable so a request
   *  survives its branch being reorganised. */
  @Index()
  @Column('uuid', { nullable: true })
  branchId: string | null;

  /** Human reference for the queue: HR-<FY>-<seq>, per bank. */
  @Column({ length: 30 })
  requestNumber: string;

  /** Which heading it should sit under. A real group id, validated at raise
   *  time, so the bank is not asked to guess what the branch meant. */
  @Column('uuid')
  groupId: string;

  /** Declared so the queue can show the heading's name without a second
   *  query — the reviewer needs "under Funds" to judge the request at all. */
  @ManyToOne(() => GlGroupEntity, { nullable: false })
  @JoinColumn({ name: 'groupId' })
  group?: GlGroupEntity;

  /**
   * The proposed name in every language the branch could supply — same
   * language map as the chart itself, so approving it is a straight copy and
   * nothing has to be retyped or re-translated.
   */
  @Column({ type: 'jsonb' })
  names: Record<string, string>;

  @Column({ type: 'varchar', length: 20, default: GlAccountKind.STANDARD })
  kind: GlAccountKind;

  /** For a CONTROL head: which customer account type rolls up into it. */
  @Column({ type: 'varchar', length: 40, nullable: true })
  controlAccountType: string | null;

  /**
   * Why the branch needs it. Required, and the single most useful field on
   * the record: a chart grows by accretion, and in five years the only thing
   * that explains why head 214 exists is what somebody typed here.
   */
  @Column({ type: 'text' })
  reason: string;

  @Column({ type: 'varchar', length: 20, default: GlHeadRequestStatus.PENDING })
  status: GlHeadRequestStatus;

  /** The head this became, once approved. */
  @Column('uuid', { nullable: true })
  createdGlAccountId: string | null;

  /** The number the BANK gave it. Recorded on the request so the branch can
   *  see the answer without going to look for the head. */
  @Column({ type: 'int', nullable: true })
  assignedCode: number | null;

  @Column('uuid', { nullable: true })
  decidedBy: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  /** Required to reject — the branch has to be told what to fix, or it will
   *  simply raise the same request again. */
  @Column({ type: 'text', nullable: true })
  decisionReason: string | null;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by' })
  requester?: UserEntity;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'decidedBy' })
  decider?: UserEntity;
}
