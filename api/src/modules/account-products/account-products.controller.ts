import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
  ParseBoolPipe,
  DefaultValuePipe,
  ParseIntPipe,
} from '@nestjs/common';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { AccountProductsService } from './account-products.service';
import {
  CreateAccountProductDto,
  UpdateAccountProductDto,
  SimulateInterestDto,
} from './dto/account-product.dto';

/**
 * Global "Manage Bank Products" surface — no :bankId in the path. Lists
 * across banks (platform view) or this bank + platform templates (bank
 * view), and lets the creator optionally target a bankId in the body —
 * a Platform Owner may leave it empty for a platform-level template that every
 * bank's branches can then reuse; a bank-scoped user is always forced onto
 * their own bank regardless of what they send (see TenantScope.resolveBankScope).
 */
@ApiTags('Account Products (Global)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('account-products')
export class AccountProductsGlobalController {
  constructor(private readonly svc: AccountProductsService) {}

  @Get()
  @RequirePermissions('account-products', 'read')
  @ApiOperation({
    summary:
      'List account products (all banks for a Platform Admin; own bank + platform templates otherwise)',
  })
  findAll(@CurrentUser() user: UserEntity) {
    return this.svc.findAllGlobal(user);
  }

  @Post('simulate')
  @RequirePermissions('account-products', 'read')
  @ApiOperation({
    summary:
      "Preview interest accrual for a hypothetical product config (the 'Test this product' panel) — calls the exact same accrual math the real interest-crediting job uses, no data is persisted",
  })
  simulate(@Body() dto: SimulateInterestDto) {
    return this.svc.simulateInterest(dto);
  }

  @Post()
  @RequirePermissions('account-products', 'create')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Create an account product — omit bankId for a platform-level template',
  })
  create(
    @Body() dto: CreateAccountProductDto,
    @CurrentUser() user: UserEntity,
  ) {
    const bankId = TenantScope.resolveBankScope(user, dto.bankId);
    return this.svc.createGlobal(bankId, dto, user);
  }

  @Get(':id')
  @RequirePermissions('account-products', 'read')
  @ApiOperation({
    summary:
      'Get a single account product by id, regardless of which bank owns it',
  })
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.findOneGlobal(id, user, true);
  }

  @Patch(':id')
  @RequirePermissions('account-products', 'update')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAccountProductDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.updateGlobal(id, dto, user);
  }

  @Patch(':id/status')
  @RequirePermissions('account-products', 'update')
  toggleStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('isActive', ParseBoolPipe) isActive: boolean,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.toggleStatusGlobal(id, isActive, user);
  }

  @Delete(':id')
  @RequirePermissions('account-products', 'delete')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.removeGlobal(id, user);
  }

  @Get(':id/change-log')
  @RequirePermissions('account-products', 'read')
  @ApiOperation({ summary: "This product's own field-level edit/status-change history" })
  async getChangeLog(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const { data, total } = await this.svc.getChangeLog(id, { limit, offset, dateFrom, dateTo });
    return { success: true, data, total };
  }
}

@ApiTags('Account Products')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/account-products')
export class AccountProductsController {
  constructor(private readonly svc: AccountProductsService) {}

  @Get()
  @RequirePermissions('account-products', 'read')
  @ApiOperation({ summary: 'List account products for a bank' })
  @ApiQuery({ name: 'activeOnly', required: false, type: Boolean })
  findAll(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Query('activeOnly', new DefaultValuePipe(false), ParseBoolPipe)
    activeOnly: boolean,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.findAll(bankId, activeOnly, user);
  }

  @Get(':id')
  @RequirePermissions('account-products', 'read')
  findOne(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.findOneForBank(bankId, id, user);
  }

  @Post()
  @RequirePermissions('account-products', 'create')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Create an account product (Bank Admin / Platform Owner)',
  })
  create(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Body() dto: CreateAccountProductDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.create(bankId, dto, user);
  }

  @Patch(':id')
  @RequirePermissions('account-products', 'update')
  @ApiOperation({ summary: 'Update account product' })
  update(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAccountProductDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.update(bankId, id, dto, user);
  }

  @Patch(':id/status')
  @RequirePermissions('account-products', 'update')
  @ApiOperation({ summary: 'Activate or deactivate an account product' })
  toggleStatus(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body('isActive', ParseBoolPipe) isActive: boolean,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.toggleStatus(bankId, id, isActive, user);
  }

  @Delete(':id')
  @RequirePermissions('account-products', 'delete')
  @ApiOperation({ summary: 'Delete an account product' })
  remove(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.remove(bankId, id, user);
  }
}
