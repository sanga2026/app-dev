import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccountingModule } from '../accounting/accounting.module';
import { PigmyCollectionEntity } from './entities/pigmy-collection.entity';
import { PigmyService } from './pigmy.service';
import { PigmyController } from './pigmy.controller';

@Module({
  imports: [TypeOrmModule.forFeature([PigmyCollectionEntity]), AccountingModule],
  providers: [PigmyService],
  controllers: [PigmyController],
})
export class PigmyModule {}
