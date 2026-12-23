import { CustomFieldsModule } from '../custom-fields/custom-fields.module';
import { Module } from '@nestjs/common';
import { GeneralLedgerModule } from '../general-ledger/general-ledger.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  MakerCheckerController,
  LoansGlobalController,
  BranchLoansController,
} from './maker-checker.controller';
import { MakerCheckerService } from './maker-checker.service';
import { NumberRangeModule } from '../number-ranges/number-range.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [
    GeneralLedgerModule,
    // Logic: This allows the MakerCheckerService to inject the 'DataSource'
    // and access the metadata of entities registered in other modules.
    TypeOrmModule,
    NumberRangeModule, // for loanNumber generation
    NotificationsModule,
    CustomFieldsModule,
  ],
  controllers: [
    MakerCheckerController,
    LoansGlobalController,
    BranchLoansController,
  ],
  providers: [MakerCheckerService],
  // Logic: Exporting the service so the LoansModule can inject it
  exports: [MakerCheckerService],
})
export class MakerCheckerModule {}
