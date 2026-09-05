import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { KycApproverEntity } from './entities/kyc-approver.entity';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { CreateKycApproverDto, UpdateKycApproverDto } from './dto/kyc-approver.dto';
import { SystemLoggingService } from '../system-logs/system-logging.service';
import { codedMessage } from '../../common/utils/coded-message.util';
import {
  CodedNotFoundException,
  CodedConflictException,
  CodedBadRequestException,
} from '../../common/utils/coded-exception.util';

/**
 * Maintains a branch's KYC approval table — the exact counterpart of
 * LoanApprovalLimitsService, and deliberately written to mirror it method for
 * method so the two stay recognisably the same feature. See KycApproverEntity
 * for the routing/auto-verify semantics this table drives.
 */
@Injectable()
export class KycApproverService {
  constructor(
    @InjectRepository(KycApproverEntity)
    private readonly repo: Repository<KycApproverEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly systemLogging: SystemLoggingService,
  ) {}

  /** Mirrors LoanApprovalLimitsService.assertBranchAccessLogged() — this table
   * governs WHO may clear customer KYC at a branch, so a cross-branch probe
   * deserves the same durable record its loan twin already writes. */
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
        'the KYC approver table for this branch',
      );
    } catch (error) {
      this.systemLogging
        .logError({
          severity: 'WARNING',
          category: 'BUSINESS_LOGIC',
          message: `Tenant bypass attempt: ${requester.email} tried to access the KYC approver table for a branch outside their own scope.`,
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

  async findAllForBranch(bankId: string, branchId: string, requester: UserEntity) {
    this.assertBranchAccessLogged(
      requester,
      bankId,
      branchId,
      'KycApproverService.findAllForBranch',
    );
    return await this.repo.find({
      where: { bankId, branchId },
      relations: ['approver'],
      order: { createdAt: 'ASC' },
      // Same defensive cap as the loan approval table — one row per configured
      // approver at a branch, not a transactional table.
      take: 100,
    });
  }

  /**
   * Staff at this branch who COULD be designated (isKycApprover on their
   * profile, active, not already in the table) — backs the Add-approver
   * modal's picker so it can only ever offer someone the create() checks
   * below would actually accept.
   */
  async findEligibleApprovers(
    bankId: string,
    branchId: string,
    requester: UserEntity,
  ) {
    this.assertBranchAccessLogged(
      requester,
      bankId,
      branchId,
      'KycApproverService.findEligibleApprovers',
    );
    const [candidates, configured] = await Promise.all([
      this.userRepo.find({
        where: { bankId, branchId, isKycApprover: true, isActive: true },
        select: ['id', 'firstName', 'middleName', 'lastName', 'email', 'staffId', 'username'],
        order: { firstName: 'ASC' },
        take: 200,
      }),
      this.repo.find({ where: { bankId, branchId }, select: ['approverId'] }),
    ]);
    const taken = new Set(configured.map((c) => c.approverId));
    return candidates.filter((u) => !taken.has(u.id));
  }

  async create(
    bankId: string,
    branchId: string,
    dto: CreateKycApproverDto,
    requester: UserEntity,
  ) {
    this.assertBranchAccessLogged(
      requester,
      bankId,
      branchId,
      'KycApproverService.create',
    );

    const approver = await this.userRepo.findOne({ where: { id: dto.approverId } });
    if (!approver)
      throw new CodedNotFoundException('KYC_APPROVERS.APPROVER_NOT_FOUND', 'Designated approver not found.');
    if (approver.branchId !== branchId) {
      throw new CodedBadRequestException(
        'KYC_APPROVERS.APPROVER_WRONG_BRANCH',
        'The designated approver must belong to this branch.',
      );
    }
    // The profile flag stays the ELIGIBILITY gate — this table is only the
    // assignment. Same two-level split loans draw between isLoanApprover and
    // their own approval table.
    if (!approver.isKycApprover) {
      throw new CodedBadRequestException(
        'KYC_APPROVERS.NOT_FLAGGED_AS_APPROVER',
        `${approver.firstName} ${approver.lastName} is not marked as a KYC approver — enable "KYC Approver" on their profile first.`,
        { firstName: approver.firstName, lastName: approver.lastName },
      );
    }
    if (!approver.isActive) {
      throw new CodedBadRequestException(
        'KYC_APPROVERS.APPROVER_INACTIVE',
        `${approver.firstName} ${approver.lastName} is currently inactive and cannot be designated as an approver.`,
        { firstName: approver.firstName, lastName: approver.lastName },
      );
    }

    const existing = await this.repo.findOne({
      where: { branchId, approverId: dto.approverId },
    });
    if (existing) {
      throw new CodedConflictException(
        'KYC_APPROVERS.ALREADY_CONFIGURED',
        'This user is already a KYC approver for this branch.',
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

  async update(id: string, dto: UpdateKycApproverDto, requester: UserEntity) {
    const row = await this.repo.findOne({ where: { id } });
    if (!row) throw new CodedNotFoundException('KYC_APPROVERS.NOT_FOUND', 'KYC approver entry not found.');
    this.assertBranchAccessLogged(
      requester,
      row.bankId,
      row.branchId,
      'KycApproverService.update',
    );

    Object.assign(row, dto);
    row.updatedBy = requester.id;
    return await this.repo.save(row);
  }

  async remove(id: string, requester: UserEntity) {
    const row = await this.repo.findOne({ where: { id } });
    if (!row) throw new CodedNotFoundException('KYC_APPROVERS.NOT_FOUND', 'KYC approver entry not found.');
    this.assertBranchAccessLogged(
      requester,
      row.bankId,
      row.branchId,
      'KycApproverService.remove',
    );

    await this.repo.remove(row);
    return { success: true, ...codedMessage('KYC_APPROVERS.REMOVED', 'KYC approver removed.') };
  }
}
