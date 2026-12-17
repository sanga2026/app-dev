import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenantLifecycleEventEntity } from './entities/tenant-lifecycle-event.entity';
import { TenantLifecycleService } from './tenant-lifecycle.service';

/** Global so banks, branches and billing can record events without import cycles. */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([TenantLifecycleEventEntity])],
  providers: [TenantLifecycleService],
  exports: [TenantLifecycleService],
})
export class TenantLifecycleModule {}
