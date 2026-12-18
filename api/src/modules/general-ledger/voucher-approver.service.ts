import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, In } from 'typeorm';
import { VoucherApproverEntity } from './entities/voucher-approver.entity';
import { UserEntity } from '../users/entities/user.entity';
import { RoleEntity } from '../access-control/entities/role.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import {
  CreateVoucherApproverDto,
  UpdateVoucherApproverDto,
} from './dto/voucher-approver.dto';
import { SystemLoggingService } from '../system-logs/system-logging.service';
import { codedMessage } from '../../common/utils/coded-message.util';
import {
  CodedNotFoundException,
  CodedConflictException,
  CodedBadRequestException,
} from '../../common/utils/coded-exception.util';

/**
 * Maintains a branch's voucher approval table — the third of the family that
 * already holds LoanApprovalLimitsService and KycApproverService, written to
 * mirror them method for method so all three stay recognisably one feature.
 * See VoucherApproverEntity for the routing and auto-post semantics this
 * table drives.
 *
 * The one difference worth naming: loans and KYC gate eligibility on a
 * profile flag (isLoanApprover / isKycApprover), because approving a loan is
 * a thing about a person. Passing a voucher is already governed by a role
 * permission — general-ledger.approveVoucher — so that is the eligibility
 * gate here, and no new flag is invented to duplicate it.
 */
@Injectable()
export class VoucherApproverService {
  constructor(
    @InjectRepository(VoucherApproverEntity)
    private readonly repo: Repository<VoucherApproverEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(RoleEntity)
    private readonly roleRepo: Repository<RoleEntity>,
    private readonly systemLogging: SystemLoggingService,
  ) {}

  /** Mirrors its two twins: this table governs who may move money into the
   *  books at a branch, so a cross-branch probe leaves the same durable
   *  record theirs do. */
  private assertBranchAccessLogged(
    requester: UserEntity,
    bankId: string,
    branchId: string,
    operation: string,
  ) {
    try {
      TenantScope.assertBranchAccess(
        requester,
        bankId,
        branchId,
        'the voucher approver table for this branch',
      );
    } catch (error) {
      this.systemLogging
        .logError({
          severity: 'WARNING',
          category: 'BUSINESS_LOGIC',
          message: `Tenant bypass attempt: ${requester.email} tried to access the voucher approver table for a branch outside their own scope.`,
          operation,
          bankId: requester.bankId ?? null,
          branchId: requester.branchId ?? null,
          userId: requester.id,
          statusCode: 403,
          context: { attemptedBankId: bankId, attemptedBranchId: branchId },
        })
        .catch(() => {});
      throw error;
    }
  }

  /** Whether a user's role actually permits approving vouchers — the
   *  eligibility gate this table assigns from. */
  private async mayApproveVouchers(user: UserEntity): Promise<boolean> {
    if (!user.roleId) return false;
    const role = await this.roleRepo.findOne({ where: { id: user.roleId } });
    const perms = (role?.permissions ?? {}) as Record<string, any>;
    return perms?.['general-ledger']?.approveVoucher === true;
  }

  async findAllForBranch(bankId: string, branchId: string, requester: UserEntity) {
    this.assertBranchAccessLogged(
      requester, bankId, branchId, 'VoucherApproverService.findAllForBranch',
    );
    return await this.repo.find({
      where: { bankId, branchId, deletedAt: IsNull() },
      relations: ['approver'],
      order: { createdAt: 'ASC' },
      // Same defensive cap as its twins — one row per configured approver at
      // a branch, not a transactional table.
      take: 100,
    });
  }

  /**
   * Staff at this branch who COULD be designated — their role grants
   * approveVoucher, they are active, and they are not already in the table.
   * Backs the Add-approver picker so it can only ever offer someone create()
   * would accept.
   */
  async findEligibleApprovers(bankId: string, branchId: string, requester: UserEntity) {
    this.assertBranchAccessLogged(
      requester, bankId, branchId, 'VoucherApproverService.findEligibleApprovers',
    );
    const [candidates, configured] = await Promise.all([
      this.userRepo.find({
        // The profile flag says who may be named, like isLoanApprover /
        // isKycApprover; the role still has to allow approving vouchers.
        where: { bankId, branchId, isActive: true, isVoucherApprover: true },
        select: ['id', 'firstName', 'middleName', 'lastName', 'email', 'staffId', 'username', 'roleId'],
        order: { firstName: 'ASC' },
        take: 200,
      }),
      this.repo.find({ where: { bankId, branchId, deletedAt: IsNull() }, select: ['approverId'] }),
    ]);
    const taken = new Set(configured.map((c) => c.approverId));

    // One role lookup per distinct role, not per candidate.
    const roleIds = [...new Set(candidates.map((u) => u.roleId).filter(Boolean))] as string[];
    const roles = roleIds.length ? await this.roleRepo.findByIds(roleIds) : [];
    const permits = new Map(
      roles.map((r) => [
        r.id,
        ((r.permissions ?? {}) as Record<string, any>)?.['general-ledger']?.approveVoucher === true,
      ]),
    );

    return candidates.filter(
      (u) => !taken.has(u.id) && !!u.roleId && permits.get(u.roleId) === true,
    );
  }

  async create(
    bankId: string,
    branchId: string,
    dto: CreateVoucherApproverDto,
    requester: UserEntity,
  ) {
    this.assertBranchAccessLogged(
      requester, bankId, branchId, 'VoucherApproverService.create',
    );

    const approver = await this.userRepo.findOne({ where: { id: dto.approverId } });
    if (!approver) {
      throw new CodedNotFoundException(
        'VOUCHER_APPROVERS.APPROVER_NOT_FOUND', 'Designated approver not found.',
      );
    }
    if (approver.branchId !== branchId) {
      throw new CodedBadRequestException(
        'VOUCHER_APPROVERS.APPROVER_WRONG_BRANCH',
        'The designated approver must belong to this branch.',
      );
    }
    if (!approver.isActive) {
      throw new CodedBadRequestException(
        'VOUCHER_APPROVERS.APPROVER_INACTIVE',
        `${approver.firstName} ${approver.lastName} is currently inactive and cannot be designated as an approver.`,
        { firstName: approver.firstName, lastName: approver.lastName },
      );
    }
    if (approver.isVoucherApprover !== true) {
      throw new CodedBadRequestException(
        'VOUCHER_APPROVERS.NOT_FLAGGED',
        `Turn on "Voucher approver" on ${approver.firstName} ${approver.lastName}'s user page first.`,
        { firstName: approver.firstName, lastName: approver.lastName },
      );
    }
    // The permission stays the eligibility gate; this table is the
    // assignment. Assigning someone who cannot approve would put a name in
    // the table that never receives anything.
    if (!(await this.mayApproveVouchers(approver))) {
      throw new CodedBadRequestException(
        'VOUCHER_APPROVERS.NOT_PERMITTED',
        `${approver.firstName} ${approver.lastName}'s role does not allow approving vouchers — grant that first.`,
        { firstName: approver.firstName, lastName: approver.lastName },
      );
    }

    const existing = await this.repo.findOne({
      where: { branchId, approverId: dto.approverId, deletedAt: IsNull() },
    });
    if (existing) {
      throw new CodedConflictException(
        'VOUCHER_APPROVERS.ALREADY_CONFIGURED',
        'This user is already a voucher approver for this branch.',
      );
    }

    const row = this.repo.create({
      bankId,
      branchId,
      approverId: dto.approverId,
      isActive: true,
      createdBy: requester.id,
      updatedBy: requester.id,
    });
    return await this.repo.save(row);
  }

  async update(id: string, dto: UpdateVoucherApproverDto, requester: UserEntity) {
    const row = await this.repo.findOne({ where: { id } });
    if (!row) {
      throw new CodedNotFoundException(
        'VOUCHER_APPROVERS.NOT_FOUND', 'Voucher approver entry not found.',
      );
    }
    this.assertBranchAccessLogged(
      requester, row.bankId, row.branchId, 'VoucherApproverService.update',
    );

    Object.assign(row, dto);
    row.updatedBy = requester.id;
    return await this.repo.save(row);
  }

  async remove(id: string, requester: UserEntity) {
    const row = await this.repo.findOne({ where: { id } });
    if (!row) {
      throw new CodedNotFoundException(
        'VOUCHER_APPROVERS.NOT_FOUND', 'Voucher approver entry not found.',
      );
    }
    this.assertBranchAccessLogged(
      requester, row.bankId, row.branchId, 'VoucherApproverService.remove',
    );

    await this.repo.remove(row);
    return {
      success: true,
      ...codedMessage('VOUCHER_APPROVERS.REMOVED', 'Voucher approver removed.'),
    };
  }

  // ── What the posting path asks ──────────────────────────────────────────

  /**
   * Who could actually decide a voucher at this branch, as people rather than
   * ids — what the queue needs to say "waiting on X or Y" instead of leaving
   * the person who raised it to guess.
   *
   * Two cases, matching how the decision is enforced: with a table configured
   * it is exactly those names; with none configured the enforcement falls
   * back to anyone permitted and in scope, so the answer does too. The maker
   * is removed by the caller, which knows who raised each one.
   */
  async eligibleDeciders(
    bankId: string,
    branchId?: string | null,
  ): Promise<Array<{ id: string; firstName: string; lastName: string; username: string }>> {
    const assigned = await this.activeApproverIds(branchId);
    const select = { id: true, firstName: true, lastName: true, username: true } as const;

    if (assigned.length) {
      return this.userRepo.find({
        where: { id: In(assigned), isActive: true },
        select,
        order: { firstName: 'ASC' },
      });
    }

    // Nobody assigned: whoever holds the permission and can reach this
    // branch — its own staff, plus the bank-level people who see every
    // branch.
    const candidates = await this.userRepo.find({
      where: branchId
        ? [
            { bankId, branchId, isActive: true },
            { bankId, branchId: IsNull() as any, isActive: true },
          ]
        : [{ bankId, isActive: true }],
      select: { ...select, roleId: true },
      order: { firstName: 'ASC' },
      take: 200,
    });
    const roleIds = [...new Set(candidates.map((u) => u.roleId).filter(Boolean))] as string[];
    const roles = roleIds.length ? await this.roleRepo.findByIds(roleIds) : [];
    const permits = new Map(
      roles.map((r) => [
        r.id,
        ((r.permissions ?? {}) as Record<string, any>)?.['general-ledger']?.approveVoucher === true,
      ]),
    );
    return candidates
      .filter((u) => !!u.roleId && permits.get(u.roleId) === true)
      .map(({ id, firstName, lastName, username }) => ({ id, firstName, lastName, username }));
  }

  /**
   * The people a branch's vouchers route to. Empty means no workflow is
   * configured there, which is what makes a voucher post straight away.
   */
  async activeApproverIds(branchId?: string | null): Promise<string[]> {
    if (!branchId) return [];
    const rows = await this.repo.find({
      where: { branchId, isActive: true, deletedAt: IsNull() },
      select: ['approverId'],
    });
    return rows.map((r) => r.approverId);
  }
}
