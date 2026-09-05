import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EntityChangeLogEntity } from '../entities/entity-change-log.entity';
import { EntityChangeLogService } from './entity-change-log.service';

// @Global() so EntityChangeLogService can be injected from any module
// (banks, branches, account-products, ...) without each needing to import
// this module directly — mirrors SystemLogsModule's own @Global() setup.
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([EntityChangeLogEntity])],
  providers: [EntityChangeLogService],
  exports: [EntityChangeLogService],
})
export class EntityChangeLogModule {}
