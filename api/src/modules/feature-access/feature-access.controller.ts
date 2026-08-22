import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import { CodedForbiddenException } from '../../common/utils/coded-exception.util';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { UserEntity } from '../users/entities/user.entity';

import { FeatureAccessService } from './feature-access.service';

class ExcludeBankDto {
  @IsUUID(undefined, { message: 'bankId must be a valid bank ID.' })
  bankId: string;
}

/**
 * Platform feature-exclusion catalog — same isPlatformUser() defense-in-
 * depth pattern as SubscriptionPlansController/PromotionsController: a
 * misconfigured custom role granting `feature-access:*` should still never
 * let a tenant see or edit which OTHER banks are excluded from what.
 */
@ApiTags('Feature Access')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('feature-access')
export class FeatureAccessController {
  constructor(private readonly featureAccessService: FeatureAccessService) {}

  private assertPlatform(user: UserEntity): void {
    if (!TenantScope.isPlatformUser(user)) {
      throw new CodedForbiddenException(
        'FEATURE_ACCESS.PLATFORM_ONLY_MANAGE',
        'Only platform staff can manage feature access.',
      );
    }
  }

  @Get()
  @RequirePermissions('feature-access', 'read')
  @ApiOperation({
    summary:
      'List controllable features and which banks are excluded from each',
  })
  async listAll(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    return await this.featureAccessService.listAll();
  }

  @Post(':featureKey/exclude')
  @RequirePermissions('feature-access', 'update')
  @ApiOperation({ summary: 'Exclude a bank from a feature' })
  async exclude(
    @Param('featureKey') featureKey: string,
    @Body() dto: ExcludeBankDto,
    @CurrentUser() user: UserEntity,
  ) {
    this.assertPlatform(user);
    return await this.featureAccessService.exclude(
      featureKey,
      dto.bankId,
      user.id,
    );
  }

  @Delete(':featureKey/exclude/:bankId')
  @RequirePermissions('feature-access', 'update')
  @ApiOperation({ summary: 'Re-include a previously-excluded bank' })
  async include(
    @Param('featureKey') featureKey: string,
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
  ) {
    this.assertPlatform(user);
    return await this.featureAccessService.include(featureKey, bankId);
  }
}
