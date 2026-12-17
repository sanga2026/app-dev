import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IssuedLicenceEntity } from './entities/issued-licence.entity';
import { SoftwareReleaseEntity } from './entities/software-release.entity';
import { PlatformCustomersController, ReleaseFeedController } from './platform-customers.controller';
import { PlatformCustomersService } from './platform-customers.service';

@Module({
  imports: [TypeOrmModule.forFeature([IssuedLicenceEntity, SoftwareReleaseEntity])],
  controllers: [PlatformCustomersController, ReleaseFeedController],
  providers: [PlatformCustomersService],
})
export class PlatformCustomersModule {}
