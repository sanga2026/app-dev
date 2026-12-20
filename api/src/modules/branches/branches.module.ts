import { PlanLimitsService } from '../../common/billing/plan-limits.service';
// src/modules/branches/branches.module.ts
import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BranchEntity } from './entities/branch.entity';
import { BranchSubscriptionEntity } from './entities/branch-subscription.entity';
import { CustomerEntity } from '../customers/entities/customer.entity';
import { AccountEntity } from '../accounting/entities/account.entity';
import { UserEntity } from '../users/entities/user.entity';
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import { SubscriptionPlanEntity } from '../banks/entities/subscription-plan.entity';
import { SubscriptionPaymentEntity } from '../banks/entities/subscription-payment.entity';
import { BranchesService } from './branches.service'; // Import the service
import { BranchSubscriptionService } from './branch-subscription.service';
import {
  BranchesController,
  BranchesGlobalController,
} from './branches.controller';
import { BanksModule } from '../banks/banks.module';
import { UsersModule } from '../users/users.module';
import { NumberRangeModule } from '../number-ranges/number-range.module';
import { RecordLockModule } from '../record-locks/record-lock.module';
import { ReferenceDataModule } from '../reference-data/reference-data.module';

@Module({
  imports: [
    ReferenceDataModule,
    TypeOrmModule.forFeature([
      BranchEntity,
      BranchSubscriptionEntity,
      CustomerEntity,
      AccountEntity,
      UserEntity,
      LoanApplicationEntity,
      SubscriptionPlanEntity,
      SubscriptionPaymentEntity,
    ]),
    forwardRef(() => UsersModule),
    BanksModule,
    NumberRangeModule,
    RecordLockModule,
  ],
  providers: [BranchesService, BranchSubscriptionService, PlanLimitsService],
  controllers: [BranchesController, BranchesGlobalController],
  exports: [BranchesService, BranchSubscriptionService],
})
export class BranchesModule {}
