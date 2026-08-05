import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LoanApprovalLimitEntity } from './entities/loan-approval-limit.entity';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import {
  CreateLoanApprovalLimitDto,
  UpdateLoanApprovalLimitDto,
} from './dto/loan-approval-limit.dto';

@Injectable()
export class LoanApprovalLimitsService {
  constructor(
    @InjectRepository(LoanApprovalLimitEntity)
    private readonly repo: Repository<LoanApprovalLimitEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
  ) {}

  async findAllForBranch(
    bankId: string,
    branchId: string,
    requester: UserEntity,
  ) {
    TenantScope.assertBranchAccess(
      requester,
      bankId,
      branchId,
      'the approval table for this branch',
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
    TenantScope.assertBranchAccess(
      requester,
      bankId,
      branchId,
      'the approval table for this branch',
    );

    const approver = await this.userRepo.findOne({
      where: { id: dto.approverId },
    });
    if (!approver)
      throw new NotFoundException('Designated approver not found.');
    if (approver.branchId !== branchId) {
      throw new BadRequestException(
        'The designated approver must belong to this branch.',
      );
    }
    if (!approver.isLoanApprover) {
      throw new BadRequestException(
        `${approver.firstName} ${approver.lastName} is not marked as a loan approver — enable "Loan Approver" on their profile first.`,
      );
    }
    if (!approver.isActive) {
      throw new BadRequestException(
        `${approver.firstName} ${approver.lastName} is currently inactive and cannot be designated as an approver.`,
      );
    }

    const existing = await this.repo.findOne({
      where: { branchId, approverId: dto.approverId },
    });
    if (existing) {
      throw new ConflictException(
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
    if (!limit) throw new NotFoundException('Approval limit entry not found.');
    TenantScope.assertBranchAccess(
      requester,
      limit.bankId,
      limit.branchId,
      'the approval table for this branch',
    );

    Object.assign(limit, dto);
    limit.updatedBy = requester.id;
    return await this.repo.save(limit);
  }

  async remove(id: string, requester: UserEntity) {
    const limit = await this.repo.findOne({ where: { id } });
    if (!limit) throw new NotFoundException('Approval limit entry not found.');
    TenantScope.assertBranchAccess(
      requester,
      limit.bankId,
      limit.branchId,
      'the approval table for this branch',
    );

    await this.repo.remove(limit);
    return { success: true, message: 'Approval limit entry removed.' };
  }
}
