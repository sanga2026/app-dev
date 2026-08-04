import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { FeatureExclusionEntity } from './entities/feature-exclusion.entity';
import { BankEntity } from '../banks/entities/bank.entity';
import { FeatureAccessService } from './feature-access.service';
import { FeatureAccessController } from './feature-access.controller';

/**
 * @Global() so FeatureAccessService is injectable from JwtStrategy
 * (AuthModule) and AuthService without either module needing an explicit
 * import — both are otherwise-unrelated modules that just need to read one
 * array (getExcludedFeaturesForBank()), not take on this module as a real
 * dependency. Still only ever imported/initialized once, from AppModule.
 */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([FeatureExclusionEntity, BankEntity])],
  controllers: [FeatureAccessController],
  providers: [FeatureAccessService],
  exports: [FeatureAccessService],
})
export class FeatureAccessModule {}
