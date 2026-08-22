import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RecordLockEntity } from './entities/record-lock.entity';
import { RecordLockService } from './record-lock.service';
import { RecordLockController } from './record-lock.controller';
import { RecordLockAdminController } from './record-lock-admin.controller';
import { GlobalSettingsModule } from '../global-settings/global-settings.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([RecordLockEntity]),
    GlobalSettingsModule,
  ],
  controllers: [RecordLockController, RecordLockAdminController],
  providers: [RecordLockService],
  exports: [RecordLockService],
})
export class RecordLockModule {}
