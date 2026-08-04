import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BankProductEntity } from './entities/bank-product.entity';
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import { BankProductService } from './bank-product.service';
import { BankProductController } from './bank-product.controller';
import { BanksModule } from '../banks/banks.module';
@Module({
  imports: [
    // LoanApplicationEntity registered read-only here too — so deleteProduct()
    // can check whether any loan was created against this product before
    // allowing deletion (mirrors AccountProductsService.assertNotInUse()).
    TypeOrmModule.forFeature([BankProductEntity, LoanApplicationEntity]),
    BanksModule, // <--- TO ACCESS BANK ENTITIES FOR FK RELATION
  ],
  controllers: [BankProductController],
  providers: [BankProductService],
  exports: [BankProductService],
})
export class BankProductModule {}
