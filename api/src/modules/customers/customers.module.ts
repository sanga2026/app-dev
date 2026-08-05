import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CustomersService } from './customers.service';
import {
  CustomersController,
  CustomersGlobalController,
} from './customers.controller';
import { CustomerTasksController } from './customer-tasks.controller';
import { CustomerEntity } from './entities/customer.entity';
import { UserEntity } from '../users/entities/user.entity';
// 1. Import the actual Modules
import { BanksModule } from '../banks/banks.module';
import { NumberRangeModule } from '../number-ranges/number-range.module';
import { DocumentTypeModule } from '../master-data/document-type.module';
import { BranchesModule } from '../branches/branches.module';
import { CustomFieldsModule } from '../custom-fields/custom-fields.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RecordLockModule } from '../record-locks/record-lock.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([CustomerEntity, UserEntity]),
    // 2. Add them to the imports array so their services are available
    BanksModule,
    BranchesModule,
    NumberRangeModule,
    DocumentTypeModule,
    CustomFieldsModule,
    NotificationsModule,
    RecordLockModule,
  ],
  controllers: [
    CustomersController,
    CustomersGlobalController,
    CustomerTasksController,
  ],
  providers: [CustomersService],
  exports: [CustomersService], // Export if other modules need to use customer logic
})
export class CustomersModule {}
