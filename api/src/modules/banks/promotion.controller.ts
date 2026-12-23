import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
  UseInterceptors,
  ClassSerializerInterceptor,
  ParseUUIDPipe,
  ParseBoolPipe,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { CodedForbiddenException } from '../../common/utils/coded-exception.util';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { SkipPermissionCheck } from '../../common/decorators/skip-permission-check.decorator';
import { PlatformMoney } from '../../common/decorators/platform-money.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { UserEntity } from '../users/entities/user.entity';

import { PromotionsService } from './promotion.service';
import { CreatePromotionDto } from './dto/create-promotion.dto';
import { UpdatePromotionDto } from './dto/update-promotion.dto';

/**
 * Platform promotions catalog — a top-level resource (not nested under
 * /banks/:bankId), mirrors SubscriptionPlansController exactly: gated by
 * its own `promotions` permission-matrix resource (PLATFORM_OWNER only) plus
 * an explicit isPlatformUser() defense-in-depth check on every route, since
 * a misconfigured custom role granting `promotions:read` would otherwise
 * leak the platform's entire discount strategy to a tenant.
 */
@ApiTags('Promotions')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@UseInterceptors(ClassSerializerInterceptor)
@Controller('promotions')
export class PromotionsController {
  constructor(private readonly promotionsService: PromotionsService) {}

  private assertPlatform(user: UserEntity): void {
    if (!TenantScope.isPlatformUser(user)) {
      throw new CodedForbiddenException(
        'PROMOTIONS.PLATFORM_ONLY_ACCESS',
        'Only platform staff can access the promotions catalog.',
      );
    }
  }

  @Get()
  @RequirePermissions('promotions', 'read')
  @ApiOperation({ summary: 'List the promotions catalog' })
  async findAll(
    @Query('activeOnly', new ParseBoolPipe({ optional: true }))
    activeOnly: boolean | undefined,
    @CurrentUser() user: UserEntity,
  ) {
    this.assertPlatform(user);
    return await this.promotionsService.findAll(!!activeOnly);
  }

  @Get('stats')
  @RequirePermissions('promotions', 'read')
  @PlatformMoney('read')
  @ApiOperation({ summary: 'Offers dashboard: uses, new customers, discount given, billed and collected' })
  async stats(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    return await this.promotionsService.stats();
  }

  /** Offers this bank can use now (its own and those applying on their own). */
  @Get('for-bank/:bankId')
  @SkipPermissionCheck()
  @ApiOperation({ summary: 'Offers a bank can use now' })
  async forBank(@Param('bankId', ParseUUIDPipe) bankId: string, @CurrentUser() user: UserEntity) {
    if (!TenantScope.isPlatformUser(user) && user.bankId !== bankId) {
      throw new CodedForbiddenException('BANKS.NO_INSTITUTIONAL_LINK', 'Access Denied: No institutional link found.');
    }
    return await this.promotionsService.forBank(bankId);
  }

  @Get(':id')
  @RequirePermissions('promotions', 'read')
  @ApiOperation({ summary: 'Fetch a single promotion' })
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    this.assertPlatform(user);
    return await this.promotionsService.findOne(id);
  }

  @Post()
  @RequirePermissions('promotions', 'create')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a new promotion' })
  async create(
    @Body() dto: CreatePromotionDto,
    @CurrentUser() user: UserEntity,
  ) {
    this.assertPlatform(user);
    return await this.promotionsService.create(dto, user.id);
  }

  @Patch(':id')
  @RequirePermissions('promotions', 'update')
  @ApiOperation({ summary: "Update a promotion's terms/eligibility" })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePromotionDto,
    @CurrentUser() user: UserEntity,
  ) {
    this.assertPlatform(user);
    return await this.promotionsService.update(id, dto, user.id);
  }

  @Patch(':id/status')
  @RequirePermissions('promotions', 'update')
  @ApiOperation({ summary: 'Activate or disable a promotion' })
  async setActive(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('isActive', ParseBoolPipe) isActive: boolean,
    @CurrentUser() user: UserEntity,
  ) {
    this.assertPlatform(user);
    return await this.promotionsService.setActive(id, isActive, user.id);
  }
}
