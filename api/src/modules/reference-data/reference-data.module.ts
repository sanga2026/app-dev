import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReferenceListEntryEntity } from './entities/reference-list-entry.entity';
import { TicketEntity } from '../tickets/entities/ticket.entity';
import { BankEntity } from '../banks/entities/bank.entity';
import { CustomerEntity } from '../customers/entities/customer.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { ReferenceListService } from './reference-list.service';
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
  providers: [ReferenceListService],
  exports: [ReferenceListService],
})
export class ReferenceDataModule {}
