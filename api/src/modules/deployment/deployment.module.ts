import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { InstallationStateEntity } from './entities/installation-state.entity';
import { DeploymentController } from './deployment.controller';
import { LicenceService } from './licence.service';
import { LicenceMiddleware } from './licence.middleware';
import { UpdatesService } from './updates.service';
import { BackupsService } from './backups.service';
import { SupportService } from './support.service';

/** Cloud / on-premise delivery: licence, updates, backups, support file. See docs/on-premise.md. */
@Module({
  imports: [TypeOrmModule.forFeature([InstallationStateEntity])],
  controllers: [DeploymentController],
  providers: [LicenceService, UpdatesService, BackupsService, SupportService],
  exports: [LicenceService],
})
export class DeploymentModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(LicenceMiddleware).forRoutes('*');
  }
}
