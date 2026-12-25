import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GeneralLedgerModule } from '../general-ledger/general-ledger.module';
import { CashCountEntity } from './entities/cash-count.entity';
import { CashCountsService } from './cash-counts.service';
import { CashCountsController } from './cash-counts.controller';

@Module({
  imports: [TypeOrmModule.forFeature([CashCountEntity]), GeneralLedgerModule],
  providers: [CashCountsService],
  controllers: [CashCountsController],
})
export class CashCountsModule {}
