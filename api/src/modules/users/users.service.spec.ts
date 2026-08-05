import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { UsersService } from './users.service';
import { UserEntity } from './entities/user.entity';
import { BanksService } from '../banks/banks.service';
import { BranchesService } from '../branches/branches.service';
import { RoleEntity } from '../access-control/entities/role.entity';
import { AuditService } from '../audit/audit.service';
import { UserRole } from '../access-control/enums/user-role.enum';

describe('UsersService.resetPasswordForUser', () => {
  let service: UsersService;
  let userRepo: { findOne: any; save: any };
  let auditService: { createLog: any };

  beforeEach(async () => {
    userRepo = {
      findOne: jest.fn(),
      save: jest.fn(),
    };

    auditService = {
      createLog: jest.fn().mockImplementation(() => Promise.resolve(undefined)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: getRepositoryToken(UserEntity), useValue: userRepo },
        { provide: BanksService, useValue: {} },
        { provide: BranchesService, useValue: {} },
        { provide: getRepositoryToken(RoleEntity), useValue: {} },
        { provide: AuditService, useValue: auditService },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  it('resets a users password and returns a temporary password', async () => {
    const requester = {
      id: 'requester-1',
      email: 'admin@bank.com',
      roleType: UserRole.BANK_ADMIN,
      bankId: 'bank-1',
    } as UserEntity;

    const targetUser = {
      id: 'user-1',
      email: 'staff@bank.com',
      bankId: 'bank-1',
      password: 'old-hash',
    } as UserEntity;

    userRepo.findOne.mockResolvedValue(targetUser);
    userRepo.save.mockResolvedValue({ ...targetUser, password: 'new-hash' });

    const result = await service.resetPasswordForUser(
      'user-1',
      requester,
      '127.0.0.1',
      'jest',
    );

    expect(userRepo.save).toHaveBeenCalled();
    expect(result.success).toBe(true);
    expect(result.data?.temporaryPassword).toBeDefined();
    expect(result.data?.temporaryPassword).toHaveLength(12);
    expect(auditService.createLog).toHaveBeenCalled();
  });
});
