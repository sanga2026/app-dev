import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccountProductEntity } from './entities/account-product.entity';
import { AccountEntity } from '../accounting/entities/account.entity';
import { BankEntity } from '../banks/entities/bank.entity';
// Registered here (not by importing LoansModule) — only needed for a
// read-only in-use count before deleting a LOAN product, and before
// deleting a SAVINGS/SHARE product another product targets (see
// assertNotInUse()'s doc comment).
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import { AccountProductsService } from './account-products.service';
import {
  AccountProductsController,
  AccountProductsGlobalController,
} from './account-products.controller';
import { RecordLockModule } from '../record-locks/record-lock.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([AccountProductEntity, AccountEntity, BankEntity, LoanApplicationEntity]),
    RecordLockModule,
  ],
  controllers: [AccountProductsController, AccountProductsGlobalController],
  providers: [AccountProductsService],
  exports: [AccountProductsService],
})
export class AccountProductsModule {}
