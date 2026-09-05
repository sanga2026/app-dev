import {
  Controller,
  Post,
  Body,
  Get,
  Patch,
  Delete,
  Param,
  Query,
  UseGuards,
  Logger,
  ParseBoolPipe,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
  DefaultValuePipe,
  ParseIntPipe,
} from '@nestjs/common';
import { CodedBadRequestException } from '../../common/utils/coded-exception.util';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { UserEntity } from '../users/entities/user.entity';
import { BankProductService } from './bank-product.service';
import { CreateBankProductDto } from './dto/create-bank-product.dto';
import { UpdateBankProductDto } from './dto/update-bank-product.dto';

@ApiTags('Bank Products')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/products')
export class BankProductController {
  private readonly logger = new Logger(BankProductController.name);

  constructor(private readonly bankProductService: BankProductService) {}

  @Post()
  @RequirePermissions('bank-products', 'create')
  @HttpCode(HttpStatus.CREATED)
  async createProduct(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Body() dto: CreateBankProductDto,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBankAccess(
      user,
      bankId,
      'bank products for this institution',
    );
    return await this.bankProductService.createProduct(bankId, dto, user);
  }

  @Get()
  @RequirePermissions('bank-products', 'read')
  async getProducts(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('search') search?: string,
    @Query('onlyActive') onlyActive?: string,
    @Query('isActive') isActiveParam?: string,
  ) {
    TenantScope.assertBankAccess(
      user,
      bankId,
      'bank products for this institution',
    );
    // isActive is the tri-state filter (true/false/omitted-for-all); onlyActive
    // is the older boolean show-active-only flag, kept for any existing caller.
    const isActive =
      isActiveParam !== undefined
        ? isActiveParam === 'true'
        : onlyActive === 'true'
          ? true
          : undefined;
    return await this.bankProductService.getProductsByBank(
      bankId,
      isActive,
      user,
    );
  }

  @Get(':productId')
  @RequirePermissions('bank-products', 'read')
  async getProduct(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBankAccess(
      user,
      bankId,
      'bank products for this institution',
    );
    return await this.bankProductService.getProduct(productId, user);
  }

  @Patch(':productId')
  @RequirePermissions('bank-products', 'update')
  async updateProduct(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: UpdateBankProductDto,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBankAccess(
      user,
      bankId,
      'bank products for this institution',
    );
    if (Object.keys(dto).length === 0)
      throw new CodedBadRequestException('BANK_PRODUCTS.REQUEST_BODY_EMPTY', 'Request body empty.');
    return await this.bankProductService.updateProduct(productId, dto, user);
  }

  @Patch(':productId/status')
  @RequirePermissions('bank-products', 'update')
  async toggleStatus(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body('isActive', ParseBoolPipe) isActive: boolean,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBankAccess(
      user,
      bankId,
      'bank products for this institution',
    );
    return await this.bankProductService.toggleProductStatus(
      productId,
      isActive,
      user,
    );
  }

  @Delete(':productId')
  @RequirePermissions('bank-products', 'delete')
  async deleteProduct(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBankAccess(
      user,
      bankId,
      'bank products for this institution',
    );
    return await this.bankProductService.deleteProduct(productId, user);
  }

  @Get(':productId/change-log')
  @RequirePermissions('bank-products', 'read')
  async getChangeLog(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    TenantScope.assertBankAccess(user, bankId, 'bank products for this institution');
    const { data, total } = await this.bankProductService.getChangeLog(productId, { limit, offset, dateFrom, dateTo });
    return { success: true, data, total };
  }
}
