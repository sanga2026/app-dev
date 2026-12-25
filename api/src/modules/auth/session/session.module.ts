import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SessionEntity } from './entities/session.entity';
import { TrustedDeviceEntity } from './entities/trusted-device.entity';
import { SessionService } from './session.service';
import { SessionController } from './session.controller';

@Module({
  imports: [TypeOrmModule.forFeature([SessionEntity, TrustedDeviceEntity])],
  controllers: [SessionController],
  providers: [SessionService],
  exports: [SessionService], // Exported for AuthModule use
})
export class SessionModule {}
