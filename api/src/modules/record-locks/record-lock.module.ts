import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RecordLockEntity } from './entities/record-lock.entity';
import { RecordLockService } from './record-lock.service';
import { RecordLockController } from './record-lock.controller';

@Module({
  imports: [TypeOrmModule.forFeature([RecordLockEntity])],
  controllers: [RecordLockController],
  providers: [RecordLockService],
  exports: [RecordLockService],
})
export class RecordLockModule {}
