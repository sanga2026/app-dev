import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SessionEntity } from '../auth/session/entities/session.entity';
import { GeneralLedgerModule } from '../general-ledger/general-ledger.module';
import { AuditModule } from '../audit/audit.module';
import { WorkingDateController } from './working-date.controller';
import { WorkingDateService } from './working-date.service';

@Module({
  imports: [TypeOrmModule.forFeature([SessionEntity]), GeneralLedgerModule, AuditModule],
  controllers: [WorkingDateController],
  providers: [WorkingDateService],
})
export class WorkingDateModule {}
