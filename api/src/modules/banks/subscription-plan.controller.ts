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
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { UserEntity } from '../users/entities/user.entity';

import { SubscriptionPlansService } from './subscription-plan.service';
import { CreateSubscriptionPlanDto } from './dto/create-subscription-plan.dto';
import { UpdateSubscriptionPlanDto } from './dto/update-subscription-plan.dto';

/**
 * Platform subscription plan catalog — a top-level resource (not nested
 * under /banks/:bankId) since a plan isn't owned by any one bank, it's a
 * platform-wide price list every bank subscribes AGAINST. Gated by its own
 * `subscription-plans` permission-matrix resource (05-system-roles.seed.ts,
 * PLATFORM_OWNER only) rather than reusing `banks`.
 *
 * Every method ALSO explicitly asserts `TenantScope.isPlatformUser()` as
 * defense-in-depth, deliberately not trusting the permission matrix alone:
 * unlike every other resource in this matrix, there is no legitimate
 * bank-scoped role this should ever be granted to (the seed intentionally
 * never exposes it in the role-editor's checkbox grid for exactly this
 * reason — see role-general.component.ts's systemResources comment), so if
 * a future custom role were ever mis-configured with `subscription-plans:
 * read`, this route-level check still stops it — these endpoints have no
 * bankId scoping at all, so a leak here would expose the ENTIRE platform's
 * pricing catalog, not just one tenant's own data.
 */
@ApiTags('Subscription Plans')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@UseInterceptors(ClassSerializerInterceptor)
@Controller('subscription-plans')
export class SubscriptionPlansController {
  constructor(private readonly plansService: SubscriptionPlansService) {}

  private assertPlatform(user: UserEntity): void {
    if (!TenantScope.isPlatformUser(user)) {
      throw new CodedForbiddenException(
        'SUBSCRIPTION_PLANS.PLATFORM_ONLY_ACCESS',
        'Only platform staff can access the subscription plan catalog.',
      );
    }
  }

  @Get()
  @RequirePermissions('subscription-plans', 'read')
  @ApiOperation({ summary: 'List the subscription plan catalog' })
  async findAll(
    @Query('activeOnly', new ParseBoolPipe({ optional: true }))
    activeOnly: boolean | undefined,
    @CurrentUser() user: UserEntity,
  ) {
    this.assertPlatform(user);
    return await this.plansService.findAll(!!activeOnly);
  }

  @Get('features')
  @RequirePermissions('subscription-plans', 'read')
  @ApiOperation({ summary: 'Every feature a plan can include (core and optional)' })
  features() {
    return this.plansService.features();
  }

  @Get(':id/subscribers')
  @RequirePermissions('subscription-plans', 'read')
  @ApiOperation({ summary: 'Banks on this plan (and joining or leaving it), with their standing' })
  async subscribers(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    this.assertPlatform(user);
    const allowed = ['ACTIVE', 'SETTING_UP', 'OVERDUE', 'SUSPENDED', 'STOPPED', 'JOINING', 'LEAVING'];
    return this.plansService.subscribers(id, {
      status: status && allowed.includes(status) ? status : undefined,
      search: search?.slice(0, 100), page: Number(page) || 1, limit: Number(limit) || 25,
    });
  }

  @Get(':id')
  @RequirePermissions('subscription-plans', 'read')
  @ApiOperation({ summary: 'Fetch a single subscription plan' })
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    this.assertPlatform(user);
    return await this.plansService.findOne(id);
  }

  @Post()
  @RequirePermissions('subscription-plans', 'create')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a new subscription plan' })
  async create(
    @Body() dto: CreateSubscriptionPlanDto,
    @CurrentUser() user: UserEntity,
  ) {
    this.assertPlatform(user);
    return await this.plansService.create(dto, user.id);
  }

  @Patch(':id')
  @RequirePermissions('subscription-plans', 'update')
  @ApiOperation({ summary: "Update a subscription plan's pricing/caps" })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSubscriptionPlanDto,
    @CurrentUser() user: UserEntity,
  ) {
    this.assertPlatform(user);
    return await this.plansService.update(id, dto, user.id);
  }

  @Patch(':id/status')
  @RequirePermissions('subscription-plans', 'update')
  @ApiOperation({ summary: 'Activate or retire a subscription plan' })
  async setActive(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('isActive', ParseBoolPipe) isActive: boolean,
    @CurrentUser() user: UserEntity,
  ) {
    this.assertPlatform(user);
    return await this.plansService.setActive(id, isActive, user.id);
  }
}
