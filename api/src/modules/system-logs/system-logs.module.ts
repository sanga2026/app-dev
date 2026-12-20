import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemLogEntity } from './entities/system-log.entity';
import { BankEntity } from '../banks/entities/bank.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { SystemLoggingService } from './system-logging.service';
import { SystemLogsService } from './system-logs.service';
import { SystemLogsController } from './system-logs.controller';
import { SystemHeartbeatService } from './system-heartbeat.service';
import { SystemDbHealthService } from './system-db-health.service';
import { GlobalSettingsModule } from '../global-settings/global-settings.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { UserEntity } from '../users/entities/user.entity';

// @Global() so SystemLoggingService can be injected from any other module
// (maker-checker, interest-crediting, etc.) without each of them needing to
// import SystemLogsModule directly — mirrors GlobalSettingsModule/
// FeatureAccessModule's own @Global() setup. SystemLogExceptionFilter is
// registered as APP_FILTER directly in app.module.ts (same pattern as
// AuditInterceptor's APP_INTERCEPTOR registration), not listed here — Nest
// resolves its SystemLoggingService constructor dependency from this
// module's exports regardless of where the filter class itself is imported.
@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([SystemLogEntity, BankEntity, BranchEntity, UserEntity]),
    NotificationsModule,
    GlobalSettingsModule,
  ],
  controllers: [SystemLogsController],
  providers: [
    SystemLoggingService,
    SystemLogsService,
    SystemHeartbeatService,
    SystemDbHealthService,
  ],
  exports: [SystemLoggingService, SystemLogsService],
})
export class SystemLogsModule {}
