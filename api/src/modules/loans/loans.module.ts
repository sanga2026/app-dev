import { CustomFieldsModule } from '../custom-fields/custom-fields.module';
// src/modules/loans/loans.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoanApplicationEntity } from './entities/loan-application.entity';
import { LoanOnboardingController } from './loan-onboarding.controller';
import { MakerCheckerModule } from '../maker-checker/maker-checker.module';

// --- 1. IMPORT THE MISSING BLUEPRINTS ---
import { BankEntity } from '../banks/entities/bank.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { CustomerEntity } from '../customers/entities/customer.entity';
import { LoanAuditLogEntity } from './entities/loan-audit-log.entity';
import { LoanSettlementAdjustmentEntity } from './entities/loan-settlement-adjustment.entity';
import { LoanTermsChangeLogEntity } from './entities/loan-terms-change-log.entity';
import { LoanGuarantorEntity } from './entities/loan-guarantor.entity';
import { AccountEntity } from '../accounting/entities/account.entity';
import { LoanApprovalLimitEntity } from './entities/loan-approval-limit.entity';
import { LoanApprovalLimitsService } from './loan-approval-limit.service';
import { LoanApprovalLimitsController } from './loan-approval-limit.controller';
import { UserEntity } from '../users/entities/user.entity';
import { BankProductModule } from '../bank-products/bank-product.module';
import { AccountProductEntity } from '../account-products/entities/account-product.entity';
import { LoanReminderRunEntity } from './entities/loan-reminder-run.entity';
import { LoanReminderLogEntity } from './entities/loan-reminder-log.entity';
import { LoanReminderService } from './loan-reminder.service';
import { LoanReminderController } from './loan-reminder.controller';
import { LoanReminderAccountController } from './loan-reminder-account.controller';
import { NotificationsModule } from '../notifications/notifications.module';
import { GlobalSettingsModule } from '../global-settings/global-settings.module';

@Module({
  imports: [
    CustomFieldsModule,
    // --- 2. REGISTER ALL RELATED ENTITIES ---
    TypeOrmModule.forFeature([
      LoanApplicationEntity,
      LoanAuditLogEntity,
      LoanSettlementAdjustmentEntity,
      LoanTermsChangeLogEntity,
      LoanGuarantorEntity,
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
      LoanReminderRunEntity,
      LoanReminderLogEntity,
    ]),
    MakerCheckerModule,
    // Legacy loan-product catalog — no longer used to create NEW loans, kept
    // wired so pre-migration loans' product data stays viewable/editable.
    BankProductModule,
    // LoanReminderService's own dependencies — see its class comment.
    NotificationsModule,
    GlobalSettingsModule,
  ],
  controllers: [LoanOnboardingController, LoanApprovalLimitsController, LoanReminderController, LoanReminderAccountController],
  providers: [LoanApprovalLimitsService, LoanReminderService],
  exports: [TypeOrmModule, LoanReminderService],
})
export class LoansModule {}
