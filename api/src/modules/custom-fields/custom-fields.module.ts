import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CustomFieldDefinitionEntity } from './entities/custom-field-definition.entity';
import { CustomFieldsService } from './custom-fields.service';
import { CustomFieldsController } from './custom-fields.controller';
// No other entities on purpose: in-use counts are plain SQL, so this module
// never pulls the customer/account/user entities into a load cycle.

@Module({
  imports: [TypeOrmModule.forFeature([CustomFieldDefinitionEntity])],
  controllers: [CustomFieldsController],
  providers: [CustomFieldsService],
  exports: [CustomFieldsService],
})
export class CustomFieldsModule {}
