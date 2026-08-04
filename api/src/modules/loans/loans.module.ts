// src/modules/loans/loans.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoanApplicationEntity } from './entities/loan-application.entity';
import { LoanOnboardingController } from './controllers/loan-onboarding.controller';
import { MakerCheckerModule } from '../maker-checker/maker-checker.module';

// --- 1. IMPORT THE MISSING BLUEPRINTS ---
import { BankEntity } from '../banks/entities/bank.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { CustomerEntity } from '../customers/entities/customer.entity';
import { LoanAuditLogEntity } from './entities/loan-audit-log.entity';
import { AccountEntity } from '../accounting/entities/account.entity';
import { LoanApprovalLimitEntity } from './entities/loan-approval-limit.entity';
import { LoanApprovalLimitsService } from './loan-approval-limits.service';
import { LoanApprovalLimitsController } from './loan-approval-limits.controller';
import { UserEntity } from '../users/entities/user.entity';
import { BankProductModule } from '../bank-products/bank-product.module';
import { AccountProductEntity } from '../account-products/entities/account-product.entity';

@Module({
  imports: [
    // --- 2. REGISTER ALL RELATED ENTITIES ---
    TypeOrmModule.forFeature([
      LoanApplicationEntity,
      LoanAuditLogEntity,
      BankEntity,
      BranchEntity,
      CustomerEntity,
      AccountEntity,
      LoanApprovalLimitEntity,
      UserEntity,
      // The real loan-product catalog (LOAN category) — LoanOnboardingController
      // authoritatively derives loanType/interestRate and enforces the
      // selected product's amount/tenure bounds server-side rather than
      // trusting whatever the client's form happened to send.
      AccountProductEntity,
    ]),
    MakerCheckerModule,
    // Legacy loan-product catalog — no longer used to create NEW loans, kept
    // wired so pre-migration loans' product data stays viewable/editable.
    BankProductModule,
  ],
  controllers: [LoanOnboardingController, LoanApprovalLimitsController],
  providers: [LoanApprovalLimitsService],
  exports: [TypeOrmModule]
})
export class LoansModule {}