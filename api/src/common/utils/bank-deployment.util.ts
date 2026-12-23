import { CodedBadRequestException } from './coded-exception.util';
import { BankDeploymentStatus } from '../../modules/banks/entities/bank.entity';

/**
 * Thin wrapper around BankEntity.deploymentStatus so every call site reads
 * status through one place. Kept even though the column read is now a
 * one-liner because BanksService.deploy()/undeploy() and any future
 * "is this bank allowed to do X yet" check should keep going through
 * assertDeployed() rather than re-implementing the DRAFT/ACTIVE check.
 *
 * assertBranchOperational() is the real workhorse as of the 2026-08
 * deployment redesign — every branch-scoped write (customer/account/loan/
 * user creation) should go through it, not assertDeployed() alone: a bank
 * can be deploymentStatus:ACTIVE yet isActive:false (suspended — manually
 * by the platform, or automatically for non-payment, see
 * BillingReminderService), and a branch can independently be suspended or
 * simply never activated. Branch deployment itself (BranchesService's own
 * getDeployChecklist()/deploy()) deliberately does NOT go through this —
 * it must keep working regardless of the parent bank's state, or no bank
 * could ever clear its own BRANCH checklist item on its very first branch.
 * This check belongs at the OPERATION layer only.
 */
export class BankDeployment {
  static getStatus(
    bank: { deploymentStatus?: BankDeploymentStatus | null } | null | undefined,
  ): BankDeploymentStatus {
    return bank?.deploymentStatus === BankDeploymentStatus.DRAFT
      ? BankDeploymentStatus.DRAFT
      : BankDeploymentStatus.ACTIVE;
  }

  static assertDeployed(bank: {
    name: string;
    deploymentStatus?: BankDeploymentStatus | null;
  }): void {
    if (this.getStatus(bank) === BankDeploymentStatus.DRAFT) {
      throw new CodedBadRequestException(
        'BANKS.NOT_YET_DEPLOYED',
        `'${bank.name}' has not been deployed yet. An administrator must complete the bank's deploy checklist (branches, staff, products, number ranges) before banking activities can begin.`,
        { name: bank.name },
      );
    }
  }

  static assertActive(bank: { name: string; isActive?: boolean }): void {
    if (!bank.isActive) {
      throw new CodedBadRequestException(
        'BANKS.SUSPENDED',
        `'${bank.name}' is currently suspended. Banking activity is blocked until it is reactivated.`,
        { name: bank.name },
      );
    }
  }

  static assertBranchDeployed(branch: {
    name: string;
    isActive?: boolean;
    activatedAt?: Date | null;
    suspendedForNonPaymentAt?: Date | null;
  }): void {
    if (!branch.activatedAt) {
      throw new CodedBadRequestException(
        'BRANCHES.NOT_YET_DEPLOYED',
        `'${branch.name}' has not been deployed yet. Complete its deploy checklist (staffing, plus a subscription deposit if this bank bills per-branch) before banking activities can begin there.`,
        { name: branch.name },
      );
    }
    if (!branch.isActive && branch.suspendedForNonPaymentAt) {
      // Stopped for an unpaid bill (docs/plans.md): say so, and how to restart.
      throw new CodedBadRequestException(
        'BRANCHES.STOPPED_UNPAID',
        `'${branch.name}' is stopped because its bill is unpaid. You can still view, print and pay; saving new work starts again as soon as the payment is recorded.`,
        { name: branch.name },
      );
    }
    if (!branch.isActive) {
      throw new CodedBadRequestException(
        'BRANCHES.OPERATIONS_SUSPENDED',
        `'${branch.name}' is currently suspended. Banking activity is blocked until it is resumed.`,
        { name: branch.name },
      );
    }
  }

  /**
   * The single check every branch-scoped create() should call: the bank
   * must be deployed AND active, the branch must be deployed AND active.
   * Checks the bank first (a suspended/undeployed bank is the more likely,
   * more actionable cause) so a caller always sees the most relevant reason
   * first rather than an unrelated branch-level message.
   */
  static assertBranchOperational(
    bank: { name: string; deploymentStatus?: BankDeploymentStatus | null; isActive?: boolean },
    branch: { name: string; isActive?: boolean; activatedAt?: Date | null; suspendedForNonPaymentAt?: Date | null },
  ): void {
    this.assertDeployed(bank);
    this.assertActive(bank);
    this.assertBranchDeployed(branch);
  }

  /**
   * A branch's activatedAt is permanent (see BranchEntity.activatedAt's own
   * doc comment) — it never gets un-set just because every staff member
   * assigned there was later deactivated or moved elsewhere. That's correct
   * for the deploy checklist (a transient staffing dip shouldn't kick a
   * live branch out of service), but it leaves a real gap at the OPERATION
   * layer: nothing previously stopped a customer/account/loan being opened
   * at a branch with zero people actually working there. Deliberately a
   * separate assertion from assertBranchOperational() (not folded into it)
   * because UsersService.createUser()/reassignment — the only way OUT of
   * this exact state — calls assertBranchOperational() too; if this check
   * lived there, a zero-staff branch could never be re-staffed again.
   */
  static assertBranchStaffed(
    branch: { name: string },
    hasActiveStaff: boolean,
  ): void {
    if (!hasActiveStaff) {
      throw new CodedBadRequestException(
        'BRANCHES.NO_ACTIVE_STAFF',
        `'${branch.name}' currently has no active staff assigned. Assign at least one active staff member to this branch before banking activity can begin there.`,
        { name: branch.name },
      );
    }
  }
}
