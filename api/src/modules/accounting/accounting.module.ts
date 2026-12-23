import { CustomFieldsModule } from '../custom-fields/custom-fields.module';
import { Module } from '@nestjs/common';
import { GeneralLedgerModule } from '../general-ledger/general-ledger.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccountEntity } from './entities/account.entity';
import { AccountNomineeEntity } from './entities/account-nominee.entity';
import { TransactionEntity } from './entities/transaction.entity';
import { CustomerEntity } from '../customers/entities/customer.entity';
import { AccountProductEntity } from '../account-products/entities/account-product.entity';
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import { InterestCreditingRunEntity } from './entities/interest-crediting-run.entity';
import { BankInterestScheduleEntity } from './entities/bank-interest-schedule.entity';
import { BranchInterestScheduleEntity } from './entities/branch-interest-schedule.entity';
import { BranchDepositRenewalScheduleEntity } from './entities/branch-deposit-renewal-schedule.entity';
import { DepositRenewalRunEntity } from './entities/deposit-renewal-run.entity';
import { BankDepositRenewalScheduleEntity } from './entities/bank-deposit-renewal-schedule.entity';
import { AccountsService } from './accounts.service';
import { InterestCreditingService } from './interest-crediting.service';
import { DepositRenewalService } from './deposit-renewal.service';
import {
  AccountsController,
  BranchAccountsController,
  BranchTransactionsController,
  CustomerTransactionsController,
  AccountsGlobalController,
  TransactionsGlobalController,
} from './accounts.controller';
import { NumberRangeModule } from '../number-ranges/number-range.module';
import { GlobalSettingsModule } from '../global-settings/global-settings.module';
import { RecordLockModule } from '../record-locks/record-lock.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [
    GeneralLedgerModule,
    TypeOrmModule.forFeature([
      AccountEntity,
      AccountNomineeEntity,
      TransactionEntity,
      CustomerEntity,
      AccountProductEntity,
      LoanApplicationEntity,
      InterestCreditingRunEntity,
      BankInterestScheduleEntity,
      BranchInterestScheduleEntity,
      BranchDepositRenewalScheduleEntity,
      DepositRenewalRunEntity,
      BankDepositRenewalScheduleEntity,
    ]),
    NumberRangeModule,
    GlobalSettingsModule,
    RecordLockModule,
    NotificationsModule,
    CustomFieldsModule,
  ],
  controllers: [
    AccountsController,
    BranchAccountsController,
    BranchTransactionsController,
    CustomerTransactionsController,
    AccountsGlobalController,
    TransactionsGlobalController,
  ],
  providers: [AccountsService, InterestCreditingService, DepositRenewalService],
  exports: [AccountsService, InterestCreditingService, DepositRenewalService],
})
export class AccountingModule {}
