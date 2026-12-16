import { CustomersModule } from '../customers/customers.module';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OfflineEntryEntity } from './entities/offline-entry.entity';
import { OfflineSyncService } from './offline-sync.service';
import { OfflineSyncController } from './offline-sync.controller';
import { AccountingModule } from '../accounting/accounting.module';
import { MakerCheckerModule } from '../maker-checker/maker-checker.module';
import { GlobalSettingsModule } from '../global-settings/global-settings.module';

/** Offline counter — see docs/offline-mode.md. */
@Module({
  imports: [
    TypeOrmModule.forFeature([OfflineEntryEntity]),
    AccountingModule,
    MakerCheckerModule,
    // New customers taken offline are created through CustomersService.create().
    CustomersModule,
    GlobalSettingsModule,
  ],
  controllers: [OfflineSyncController],
  providers: [OfflineSyncService],
})
export class OfflineSyncModule {}
