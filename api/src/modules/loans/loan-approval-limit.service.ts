import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LoanApprovalLimitEntity } from './entities/loan-approval-limit.entity';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import {
  CreateLoanApprovalLimitDto,
  UpdateLoanApprovalLimitDto,
} from './dto/loan-approval-limit.dto';
import { SystemLoggingService } from '../system-logs/system-logging.service';
import { codedMessage } from '../../common/utils/coded-message.util';
import {
  CodedNotFoundException,
  CodedConflictException,
  CodedBadRequestException,
} from '../../common/utils/coded-exception.util';

@Injectable()
export class LoanApprovalLimitsService {
  constructor(
    @InjectRepository(LoanApprovalLimitEntity)
    private readonly repo: Repository<LoanApprovalLimitEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly systemLogging: SystemLoggingService,
  ) {}

  /** TenantScope.assertBranchAccess wrapped with System Log capture — this
   * table governs WHO can approve loans and up to what amount, so a
   * cross-branch probe here is worth a durable record. Consolidates what
   * were 4 duplicate call sites (mirrors MakerCheckerService.assertLoanScope). */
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
        'the approval table for this branch',
      );
    } catch (error) {
      this.systemLogging
        .logError({
          severity: 'WARNING',
          category: 'BUSINESS_LOGIC',
          message: `Tenant bypass attempt: ${requester.email} tried to access the loan-approval table for a branch outside their own scope.`,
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

  async findAllForBranch(
    bankId: string,
    branchId: string,
    requester: UserEntity,
  ) {
    this.assertBranchAccessLogged(
      requester,
      bankId,
      branchId,
      'LoanApprovalLimitsService.findAllForBranch',
    );
    return await this.repo.find({
      where: { bankId, branchId },
      relations: ['approver'],
      order: { maxApprovalAmount: 'ASC' },
      // Defensive cap — one row per configured approver at a branch, not a
      // transactional table; this guards against pathological growth, not a
      // paginated UI.
      take: 100,
    });
  }

  async create(
    bankId: string,
    branchId: string,
    dto: CreateLoanApprovalLimitDto,
    requester: UserEntity,
  ) {
    this.assertBranchAccessLogged(
      requester,
      bankId,
      branchId,
      'LoanApprovalLimitsService.create',
    );

    const approver = await this.userRepo.findOne({
      where: { id: dto.approverId },
    });
    if (!approver)
      throw new CodedNotFoundException('LOAN_APPROVAL_LIMITS.APPROVER_NOT_FOUND', 'Designated approver not found.');
    if (approver.branchId !== branchId) {
      throw new CodedBadRequestException(
        'LOAN_APPROVAL_LIMITS.APPROVER_WRONG_BRANCH',
        'The designated approver must belong to this branch.',
      );
    }
    if (!approver.isLoanApprover) {
      throw new CodedBadRequestException(
        'LOAN_APPROVAL_LIMITS.NOT_FLAGGED_AS_APPROVER',
        `${approver.firstName} ${approver.lastName} is not marked as a loan approver — enable "Loan Approver" on their profile first.`,
        { firstName: approver.firstName, lastName: approver.lastName },
      );
    }
    if (!approver.isActive) {
      throw new CodedBadRequestException(
        'LOAN_APPROVAL_LIMITS.APPROVER_INACTIVE',
        `${approver.firstName} ${approver.lastName} is currently inactive and cannot be designated as an approver.`,
        { firstName: approver.firstName, lastName: approver.lastName },
      );
    }

    const existing = await this.repo.findOne({
      where: { branchId, approverId: dto.approverId },
    });
    if (existing) {
      throw new CodedConflictException(
        'LOAN_APPROVAL_LIMITS.ALREADY_CONFIGURED',
        'This user already has an approval limit configured for this branch. Edit the existing entry instead.',
      );
    }

    const limit = this.repo.create({
      bankId,
      branchId,
      approverId: dto.approverId,
      maxApprovalAmount: dto.maxApprovalAmount,
      isActive: true,
      createdBy: requester.id,
      updatedBy: requester.id,
    });
    return await this.repo.save(limit);
  }

  async update(
    id: string,
    dto: UpdateLoanApprovalLimitDto,
    requester: UserEntity,
  ) {
    const limit = await this.repo.findOne({ where: { id } });
    if (!limit) throw new CodedNotFoundException('LOAN_APPROVAL_LIMITS.NOT_FOUND', 'Approval limit entry not found.');
    this.assertBranchAccessLogged(
      requester,
      limit.bankId,
      limit.branchId,
      'LoanApprovalLimitsService.update',
    );

    Object.assign(limit, dto);
    limit.updatedBy = requester.id;
    return await this.repo.save(limit);
  }

  async remove(id: string, requester: UserEntity) {
    const limit = await this.repo.findOne({ where: { id } });
    if (!limit) throw new CodedNotFoundException('LOAN_APPROVAL_LIMITS.NOT_FOUND', 'Approval limit entry not found.');
    this.assertBranchAccessLogged(
      requester,
      limit.bankId,
      limit.branchId,
      'LoanApprovalLimitsService.remove',
    );

    await this.repo.remove(limit);
    return { success: true, ...codedMessage('LOAN_APPROVAL_LIMITS.REMOVED', 'Approval limit entry removed.') };
  }
}
