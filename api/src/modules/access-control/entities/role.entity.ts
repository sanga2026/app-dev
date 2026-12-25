import { Entity, Column, Index, Unique, ManyToOne, JoinColumn } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { BankEntity } from '../../banks/entities/bank.entity';

// grantAny/manageSystem are 'roles'-resource-only flags: grantAny lets the holder
// assign a permission they don't personally have (bypassing validatePrivilegeEscalation);
// manageSystem lets the holder edit/deactivate/delete a SYSTEM role template. Both
// replace what used to be a hardcoded Platform-Owner-identity check — matrix-driven instead.
export type PermissionAction =
  | 'read'
  | 'create'
  | 'update'
  | 'delete'
  | 'changepassword'
  | 'approve'
  | 'disburse'
  | 'repay'
  | 'reject'
  | 'export'
  | 'grantAny'
  | 'manageSystem'
  // 'accounting' resource only — reversing a mistakenly-posted transaction
  // is deliberately its own action, not folded into 'update' (account
  // status changes) or 'create' (posting the ORIGINAL transaction): the
  // whole point is that the person/role who can post a transaction isn't
  // automatically trusted to also undo one — see AccountsService.
  // reverseTransaction()'s own doc comment for the full design rationale.
  | 'reverse'
  // 'banks' resource only — identity-only lookup/resend of a bank's own
  // original admin, see BanksService.getPrimaryAdmin()'s doc comment for
  // why this is a dedicated action rather than folded into 'read'.
  // 'general-ledger' only — a BRANCH asking the bank for a ledger head it
  // needs. Its own action rather than part of manageChart, because the two
  // are opposites: manageChart changes the chart, requestHead cannot. The
  // chart is bank-wide (gl_accounts has a bankId and no branchId), so a
  // branch may only ask; the bank decides and assigns the number. Approving
  // a request is gated on manageChart, not on this.
  | 'requestHead'
  // 'general-ledger' only — banking the day's surplus cash, or drawing cash
  // for the counter. Its own action rather than part of postVoucher because
  // the two differ in reach, not just in name: this moves money between the
  // society's OWN two cash heads and can touch nothing else, whereas a
  // free-form voucher can touch any head in the chart. Granting postVoucher
  // to let a teller bank the takings would widen what they can reach far
  // beyond the job. See CashBankService.
  | 'bankTransfer'
  | 'viewAdmin'
  // 'branches' resource only — identity-only lookup + resend-welcome/
  // reset-password for a branch's own original manager, see
  // BranchesService.getPrimaryManager()'s doc comment.
  | 'viewManager'
  // 'loans' resource only — editing a disbursed loan's own copy of
  // interestRate/penalInterestRate/interestAccrualFrequency/
  // accrualTimingMode/dueDate (all snapshotted from the product at
  // disbursement, never re-read live — see LoanApplicationEntity's own
  // field comments). Deliberately its own action, not folded into 'update'
  // (accounting's own account-status action) or 'repay' (settlement) —
  // this changes what future interest/penalty calculations are based on,
  // which is a materially different kind of trust than posting a payment.
  // See AccountsService.updateLoanTerms()'s doc comment for the full design.
  | 'editTerms'
  // 'accounting' resource only — the deposit-side counterpart of
  // 'editTerms' above: editing an OPEN account's own interest rate,
  // minimum balance and withdrawal/ATM/online limits (AccountsService.
  // update()). Deliberately split out of 'update', which also covers the
  // day-to-day account-status changes (freeze/close) branch staff legitimately
  // perform — changing what an account actually earns or is allowed to move
  // is a Bank Admin / Branch Manager decision, exactly as it is for a loan.
  | 'editConfig'
  // 'customers' resource only — putting a REJECTED customer back into the
  // KYC queue after the maker has corrected whatever the approver objected
  // to (CustomersService.resubmitKyc()). Deliberately its own action rather
  // than folded into 'update': editing a customer's details is routine
  // branch work, but re-opening a decision an approver already made against
  // that customer is a workflow act, and a bank may well want the person who
  // can type a corrected Aadhaar number to be a different person from the one
  // who can re-trigger the review. Never granted to the KYC Officer role that
  // does the reviewing — that would let a rejector quietly reset their own
  // rejection.
  | 'resubmitKyc'
  // 'loans' resource only — the two ways an application leaves, or re-enters,
  // the approval queue without an approver deciding anything.
  //
  //  withdraw — the branch takes its own PENDING application back, because
  //             the member changed their mind or the branch spotted a
  //             mistake. Its own action rather than folded into 'create': a
  //             teller who may raise an application is not automatically
  //             someone who may make one disappear from an approver's queue.
  //             Never folded into 'reject' either — recording a decision
  //             nobody made, against a member's name, is exactly what this
  //             exists to avoid.
  //
  //  resubmit — a REJECTED or WITHDRAWN application goes back for another
  //             look once the maker has corrected it. Granted alongside
  //             'create', exactly as customers.resubmitKyc is: correcting a
  //             turned-down application and re-raising it is maker work, and
  //             without it a rejection is terminal — one wrong figure strands
  //             a real member. It is still its OWN action, so a bank that
  //             wants the person who fixes the data to be a different person
  //             from the one who re-opens the decision can revoke it on its
  //             own, without touching create or update.
  | 'withdraw'
  | 'resubmit'
  // 'accounting' resource only — moving money between two customer accounts
  // in one operation (AccountsService.transfer()). Deliberately its own
  // action rather than folded into 'create' (which posts a single teller
  // Credit/Debit): a transfer touches an account the operator may have no
  // other reason to be near — a stranger's, at another branch — and a bank
  // may well want counter staff who can take a deposit without also being
  // able to push money out of one customer's account into another's.
  | 'transfer'
  // 'general-ledger' resource only. The society's books are split by
  // consequence rather than by CRUD shape, because the people who do these
  // things are genuinely different people: a teller posts counter
  // transactions all day and must never restructure the chart of accounts,
  // while the bookkeeper who does has no business opening customer accounts.
  //
  //  manageChart  — change what every FUTURE statement will say.
  //  postVoucher  — hand-enter the things software cannot know (rent,
  //                 salaries, apex-bank movements).
  //  reverseEntry — correct a posted entry. Separate from postVoucher for
  //                 the same reason 'reverse' is separate on accounting:
  //                 posting and un-posting are different levels of trust.
  //  reconcile    — run the control-vs-members check.
  //  closePeriod  — lock a day/month/year so nothing can be posted into it
  //                 again. The moment the books become the audited record.
  //  approveVoucher — pass somebody ELSE's manual voucher into the books.
  //                 Separate from postVoucher for the reason maker-checker
  //                 exists at all: raising a voucher and passing one are two
  //                 different levels of trust, and a role holding only
  //                 postVoucher has every voucher it raises queued for
  //                 someone else. Nobody approves their own, whatever this
  //                 grants — see VoucherApprovalService.approve().
  | 'manageChart'
  | 'postVoucher'
  | 'reverseEntry'
  | 'reconcile'
  //  openBooks    — state what a set of books started with. Their own
    //                 software puts this under the branch's General master
    //                 ("Opening Setup"), because a branch opens its own
    //                 books; ours had it behind manageChart, which is the
    //                 far larger right to restructure the chart itself. A
    //                 branch user opening the books can only ever open their
    //                 OWN branch — the scope resolver sees to that.
  | 'closePeriod'
  | 'approveVoucher'
  | 'openBooks'
  //  adjustEntries — raise a year-end adjustment for an OPEN financial year:
  //                 add a voucher, or change/remove one by reversing it and
  //                 posting the correction. Branch manager by default.
  //  approveAdjustment — pass or send back somebody else's adjustment, and
  //                 keep the branch's adjustment approver list. Nobody
  //                 approves their own — see LedgerAdjustmentService.
  | 'adjustEntries'
  | 'approveAdjustment'
  // 'billing' (a bank's or branch's own bill) — paying it and changing
  // the plan are separate trust from seeing it.
  | 'pay'
  | 'changePlan'
  // 'dashboard' — which parts of the Home page a role sees.
  | 'finance'
  | 'followUps'
  // 'chat' — platform help desk (listed to every bank) and the bank-side
  // people platform staff may start a chat with.
  | 'helpDesk'
  | 'platformContact';

export type ResourcePermissions = Partial<Record<PermissionAction, boolean>>;

// Sidebar visibility map — keyed by resource name (not action), unlike every
// other entry in PermissionMatrix. Absent/undefined = not configured (falls
// back to that resource's own 'read' CRUD permission); explicit true/false
// always wins. See portal AuthService.hasPermission()'s 'navigation' branch
// and layout.component.ts's buildMenu() for the two consumers of this shape.
export type NavigationVisibility = Partial<Record<string, boolean>>;

// Hierarchy traits that aren't resource CRUD — same idea as `navigation`
// above. Lets a bank-custom role opt into tier-specific business behavior
// without needing to match a hardcoded system-role slug:
//  - managerTier: this role reaches L3 (manager tier) within branch scope
//    instead of L4 (see RoleHierarchy.computeLevel()) — previously hardcoded
//    to `role === 'BRANCH_MANAGER'`.
//  - platformIdentity: this role represents a platform identity (hidden from
//    bank-scoped role pickers) — previously a hardcoded [PLATFORM_OWNER, SUPPORT]
//    list in RolesService.
//  - branchLevel: a user with this role must belong to a branch (the
//    standard Auditor) — previously a hardcoded `role === 'AUDITOR'` check.
export interface HierarchyTraits {
  managerTier?: boolean;
  platformIdentity?: boolean;
  branchLevel?: boolean;
}

export interface PermissionMatrix {
  navigation?: NavigationVisibility;
  hierarchy?: HierarchyTraits;
  platform?: ResourcePermissions; // Platform-owner-only actions (e.g. onboarding another Platform Owner)
  banks?: ResourcePermissions;
  branches?: ResourcePermissions;
  customers?: ResourcePermissions;
  // bankWideApprover (loans-resource-only flag): blanket loan-approval authority
  // across the whole bank regardless of branch-level LoanApprovalLimitEntity
  // config — see TenantScope.isBankWideLoanApprover(). Previously hardcoded to
  // `roleType === 'BANK_ADMIN'`.
  loans?: ResourcePermissions & { bankWideApprover?: boolean };
  'bank-products'?: ResourcePermissions;
  'account-products'?: ResourcePermissions;
  users?: ResourcePermissions;
  roles?: ResourcePermissions;
  geography?: ResourcePermissions;
  currencies?: ResourcePermissions;
  'master-data'?: ResourcePermissions;
  'custom-fields'?: ResourcePermissions;
  reports?: ResourcePermissions;
  'global-settings'?: ResourcePermissions;
  accounting?: ResourcePermissions;
  audit?: ResourcePermissions;
  // Onboarding/managing Support-role staff accounts specifically — separate
  // from the general 'users' resource (which a Bank Admin also has, but only
  // ever reaches their own bank's users; this gates the Platform-Owner-only
  // platform-wide Support Team screen).
  'support-team'?: ResourcePermissions;
  // agent (tickets-resource-only flag): eligible to be assigned/auto-assigned
  // support tickets — see TenantScope.isSupportStaff()/canManageTickets() and
  // TicketsService's agent lookups. Previously hardcoded to `roleType === 'SUPPORT'`.
  tickets?: ResourcePermissions & { agent?: boolean };
  [resource: string]:
    | ResourcePermissions
    | NavigationVisibility
    | HierarchyTraits
    | undefined;
}

@Entity('roles')
@Unique('UQ_TENANT_ROLE_SLUG', ['bankId', 'role'])
export class RoleEntity extends BaseBankingEntity {
  @Index()
  @Column({ type: 'varchar', length: 50 })
  role: string; // e.g. 'TELLER', 'BRANCH_MANAGER'

  @Index()
  @Column({ type: 'varchar', length: 100 })
  name: string; // display name e.g. 'Senior Teller'

  @Column({ type: 'text', nullable: true })
  description: string;

  /**
   * The role's own name/description, in a script the creating admin chose
   * to type in — same jsonb pattern as BankEntity/BranchEntity/UserEntity.
   * localizedNames. Only meaningful for a bank-custom role (a system
   * role's name is effectively a fixed platform label); the Latin columns
   * above stay the record of truth.
   */
  @Column({ type: 'jsonb', nullable: true })
  localizedNames: Record<string, Record<string, string>> | null;

  // NULL = Global Template (Platform Owner). UUID = Bank Custom Role.
  @Index()
  @Column({ type: 'uuid', nullable: true })
  bankId: string | null;

  @ManyToOne(() => BankEntity, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'bankId' })
  bank: BankEntity;

  // TRUE = Hardcoded platform role (cannot be deleted)
  @Column({ type: 'boolean', default: false })
  isSystemRole: boolean;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  /**
   * GRANULAR PERMISSION MATRIX
   * Structure: { resource: { read, create, update, delete, approve, disburse, reject, export } }
   * GIN index on JSONB for fast querying.
   */
  @Column({ type: 'jsonb', default: {} })
  permissions: PermissionMatrix;
}
