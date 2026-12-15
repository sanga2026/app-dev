import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReferenceListEntryEntity } from './entities/reference-list-entry.entity';
import { TicketEntity } from '../tickets/entities/ticket.entity';
import { BankEntity } from '../banks/entities/bank.entity';
import { CustomerEntity } from '../customers/entities/customer.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { ReferenceListService } from './reference-list.service';
import { ReferenceValueService } from './reference-value.service';
import { ReferenceListController } from './reference-list.controller';
import { PlatformLanguageModule } from '../platform-languages/platform-language.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ReferenceListEntryEntity,
      TicketEntity,
      BankEntity,
      CustomerEntity,
      BranchEntity,
    ]),
    PlatformLanguageModule,
  ],
  controllers: [ReferenceListController],
  providers: [ReferenceListService, ReferenceValueService],
  // ReferenceValueService is exported so the modules that WRITE these values
  // (customers, branches, banks, tickets) can check them at the point of write.
  exports: [ReferenceListService, ReferenceValueService],
})
export class ReferenceDataModule {}
