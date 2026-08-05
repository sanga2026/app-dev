import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccountProductEntity } from './entities/account-product.entity';
import { AccountEntity } from '../accounting/entities/account.entity';
import { BankEntity } from '../banks/entities/bank.entity';
import { AccountProductsService } from './account-products.service';
import {
  AccountProductsController,
  AccountProductsGlobalController,
} from './account-products.controller';
import { RecordLockModule } from '../record-locks/record-lock.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([AccountProductEntity, AccountEntity, BankEntity]),
    RecordLockModule,
  ],
  controllers: [AccountProductsController, AccountProductsGlobalController],
  providers: [AccountProductsService],
  exports: [AccountProductsService],
})
export class AccountProductsModule {}
