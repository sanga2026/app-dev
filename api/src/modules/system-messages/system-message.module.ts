import { Module, Global } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemMessageEntity } from './entities/system-message.entity';
import { SystemMessageService } from './system-message.service';
import { SystemMessageController } from './system-message.controller';
import { PlatformLanguageModule } from '../platform-languages/platform-language.module';

// @Global — SystemMessageService is called from the language-aware exception
// filter (a global APP_FILTER, itself outside any single feature module's
// import graph) and, over time, from throw sites across every module. Same
// reasoning SystemLoggingService/GlobalSettingsService are already global for.
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([SystemMessageEntity]), PlatformLanguageModule],
  controllers: [SystemMessageController],
  providers: [SystemMessageService],
  exports: [SystemMessageService],
})
export class SystemMessageModule {}
