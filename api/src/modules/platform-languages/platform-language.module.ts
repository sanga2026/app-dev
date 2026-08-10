import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PlatformLanguageEntity } from './entities/platform-language.entity';
import { PlatformLanguageService } from './platform-language.service';
import { PlatformLanguageController } from './platform-language.controller';

@Module({
  imports: [TypeOrmModule.forFeature([PlatformLanguageEntity])],
  controllers: [PlatformLanguageController],
  providers: [PlatformLanguageService],
  exports: [PlatformLanguageService],
})
export class PlatformLanguageModule {}
