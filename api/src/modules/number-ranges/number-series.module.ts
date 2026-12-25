import { Global, Module } from '@nestjs/common';
import { NumberSeriesService } from './number-series.service';

/** Global so the ledger, investments, accounts and loans can take the next
 *  branch number without importing NumberRangeModule (and its BanksModule
 *  chain), which would create module cycles. */
@Global()
@Module({
  providers: [NumberSeriesService],
  exports: [NumberSeriesService],
})
export class NumberSeriesModule {}
