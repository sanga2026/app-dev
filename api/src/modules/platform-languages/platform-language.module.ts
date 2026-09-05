import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PlatformLanguageEntity } from './entities/platform-language.entity';
import { PlatformLanguageService } from './platform-language.service';
import { PlatformLanguageController } from './platform-language.controller';
// Registered here rather than importing UsersModule (avoids a module import
// cycle) — only needed for a read-only in-use count before deleting a
// language (see remove()'s doc comment).
import { UserEntity } from '../users/entities/user.entity';

@Module({
  imports: [TypeOrmModule.forFeature([PlatformLanguageEntity, UserEntity])],
  controllers: [PlatformLanguageController],
  providers: [PlatformLanguageService],
  exports: [PlatformLanguageService],
})
export class PlatformLanguageModule {}
