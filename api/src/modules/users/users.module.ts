import { CustomFieldsModule } from '../custom-fields/custom-fields.module';
import { PlanLimitsService } from '../../common/billing/plan-limits.service';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { UserEntity } from './entities/user.entity';
import { BanksModule } from '../banks/banks.module';
import { BranchesModule } from '../branches/branches.module';
import { RoleEntity } from '../access-control/entities/role.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { LoanApprovalLimitEntity } from '../loans/entities/loan-approval-limit.entity';
import { AuditModule } from '../audit/audit.module';
import { RecordLockModule } from '../record-locks/record-lock.module';
import { PlatformLanguageModule } from '../platform-languages/platform-language.module';
import { GlobalSettingsModule } from '../global-settings/global-settings.module';

@Module({
  // 1. Register the User Entity for TypeORM
  imports: [
    // LoanApprovalLimitEntity is read-only here too — just so remove() can
    // check whether the user being deleted is a configured loan approver.
    TypeOrmModule.forFeature([
      UserEntity,
      RoleEntity,
      BranchEntity,
      LoanApprovalLimitEntity,
    ]),
    BanksModule,
    BranchesModule,
    AuditModule,
    RecordLockModule,
    CustomFieldsModule,
    PlatformLanguageModule,
    GlobalSettingsModule,
  ],

  // 2. Register the Controller to handle HTTP requests
  controllers: [UsersController],

  // 3. Register the Service to handle business logic
  providers: [UsersService, PlanLimitsService],

  // 4. Export the Service so other modules can use it
  exports: [UsersService],
})
export class UsersModule {}
