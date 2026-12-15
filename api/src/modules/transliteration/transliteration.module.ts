import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BankEntity } from '../banks/entities/bank.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { TransliterationController } from './transliteration.controller';
import { TransliterationService } from './transliteration.service';

@Module({
  imports: [TypeOrmModule.forFeature([BankEntity, BranchEntity])],
  controllers: [TransliterationController],
  providers: [TransliterationService],
  exports: [TransliterationService],
})
export class TransliterationModule {}
