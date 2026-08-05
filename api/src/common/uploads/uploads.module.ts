import { Module } from '@nestjs/common';
import { UploadsController } from './uploads.controller';
import { GlobalSettingsModule } from '../../modules/global-settings/global-settings.module';

@Module({
  imports: [GlobalSettingsModule],
  controllers: [UploadsController],
})
export class UploadsModule {}
