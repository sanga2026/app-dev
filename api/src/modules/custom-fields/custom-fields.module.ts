import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CustomFieldDefinitionEntity } from './entities/custom-field-definition.entity';
import { CustomFieldsService } from './custom-fields.service';
import { CustomFieldsController } from './custom-fields.controller';
// Registered here (not by importing CustomersModule, which would create a
// module import cycle since CustomersModule already imports THIS module) —
// only needed for a read-only in-use count before deleting a field
// definition (see remove()'s doc comment).
import { CustomerEntity } from '../customers/entities/customer.entity';

@Module({
  imports: [TypeOrmModule.forFeature([CustomFieldDefinitionEntity, CustomerEntity])],
  controllers: [CustomFieldsController],
  providers: [CustomFieldsService],
  exports: [CustomFieldsService],
})
export class CustomFieldsModule {}
