import {
  Controller,
  Post,
  Body,
  Param,
  Get,
  Patch,
  Delete,
  Query,
  Logger,
  HttpStatus,
  HttpCode,
  Headers,
  UseGuards,
  ParseBoolPipe,
  ParseUUIDPipe,
  DefaultValuePipe,
  ParseIntPipe,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { CustomersService } from './customers.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { CodedBadRequestException } from '../../common/utils/coded-exception.util';
import { UserEntity } from '../users/entities/user.entity';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';
import { UpdateCustomerStatusDto } from './dto/update-customer-status.dto';
import { RejectKycDto } from './dto/reject-kyc.dto';
import { ResubmitKycDto } from './dto/resubmit-kyc.dto';
import { CustomerOnboardCheckDto } from './dto/customer-onboard-check.dto';
import { SystemMessageService } from '../system-messages/system-message.service';

type Checked = { code: string; message: string; params?: Record<string, string | number> };
/** Puts each check result in the reader's language. */
function translateChecks<T extends Checked>(sm: SystemMessageService, lang: string, list: T[]): T[] {
  return list.map((c) => ({ ...c, message: sm.translate(c.code, lang, c.params, c.message) }));
}

@ApiTags('Customer Management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/branches/:branchId/customers')
export class CustomersController {
  private readonly logger = new Logger(CustomersController.name);

  constructor(
    private readonly customerService: CustomersService,
    private readonly systemMessages: SystemMessageService,
  ) {}

  /** Checks add-customer answers (ID number, PAN, phone) before anything is saved. */
  @Post('onboard-check')
  @RequirePermissions('customers', 'create')
  @HttpCode(HttpStatus.OK)
  async onboardCheck(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: CustomerOnboardCheckDto,
    @CurrentUser() user: UserEntity,
    @Headers('x-language') xLang?: string,
  ) {
    TenantScope.assertBranchAccess(user, bankId, branchId, 'customer records for this branch');
    const res = await this.customerService.onboardCheck(bankId, branchId, dto);
    const lang = this.systemMessages.resolveRequestLanguage(user, xLang);
    res.data.conflicts = translateChecks(this.systemMessages, lang, res.data.conflicts);
    res.data.notes = translateChecks(this.systemMessages, lang, res.data.notes);
    return res;
  }

  /** Counts for the customer list cards of this branch. */
  @Get('counts')
  @RequirePermissions('customers', 'read')
  async counts(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBranchAccess(user, bankId, branchId, 'customer records for this branch');
    return this.customerService.listCounts(bankId, branchId);
  }

  @Post()
  @RequirePermissions('customers', 'create')
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: CreateCustomerDto,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBranchAccess(
      user,
      bankId,
      branchId,
      'customer records for this branch',
    );
    dto.bankId = bankId;
    dto.branchId = branchId;
    const requiredKyc = [
      'governmentId',
      'governmentIdType',
      'firstName',
      'lastName',
      'phoneNumber',
    ];
    const missing = requiredKyc.filter(
      (field) => !dto[field as keyof CreateCustomerDto],
    );
    if (missing.length > 0) {
      throw new CodedBadRequestException(
        'CUSTOMERS.KYC_MISSING_FIELDS',
        `KYC Violation: Missing mandatory fields: ${missing.join(', ')}`,
        { fields: missing.join(', ') },
      );
    }
    return await this.customerService.create(dto, user);
  }

  @Get()
  @RequirePermissions('customers', 'read')
  async findAll(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
    @Query('isActive', new ParseBoolPipe({ optional: true }))
    isActive?: boolean,
    @Query('search') search?: string,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit?: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset?: number,
    @Query('kycStatus') kycStatus?: string,
    @Query('flag') flag?: string,
  ) {
    TenantScope.assertBranchAccess(
      user,
      bankId,
      branchId,
      'customer records for this branch',
    );
    return await this.customerService.findAll(
      user,
      branchId,
      isActive,
      search,
      limit,
      offset,
      undefined,
      kycStatus,
      flag,
    );
  }

  @Get(':identifier')
  @RequirePermissions('customers', 'read')
  async findOne(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('identifier') identifier: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBranchAccess(
      user,
      bankId,
      branchId,
      'customer records for this branch',
    );
    return await this.customerService.findOne(identifier, user);
  }

  @Patch(':id')
  @RequirePermissions('customers', 'update')
  async update(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCustomerDto,
    @CurrentUser() user: UserEntity,
  ) {
    // Locked-field enforcement (bankId/branchId/customerNumber/governmentId/
    // governmentIdType/isActive/isBlacklisted/isLocked/kycStatus — the
    // latter 4 aren't even fields UpdateCustomerDto declares, so the
    // ValidationPipe already refuses them unconditionally) lives solely in
    // CustomersService.update()'s `lockedFields` check now. This used to
    // also duplicate a subset of that check here, checking mostly-dead
    // conditions that diverged from the service's own list.
    TenantScope.assertBranchAccess(
      user,
      bankId,
      branchId,
      'customer records for this branch',
    );
    return await this.customerService.update(id, dto, user);
  }

  @Delete(':id')
  @RequirePermissions('customers', 'delete')
  async remove(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.customerService.remove(bankId, branchId, id, user);
  }

  @Patch(':id/status')
  @RequirePermissions('customers', 'update')
  async updateStatus(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() statusDto: UpdateCustomerStatusDto,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBranchAccess(
      user,
      bankId,
      branchId,
      'customer records for this branch',
    );
    if (Object.keys(statusDto).length === 0) {
      throw new CodedBadRequestException('CUSTOMERS.STATUS_FLAG_REQUIRED', 'Provide at least one status flag.');
    }
    return await this.customerService.updateStatus(id, statusDto, user);
  }

  @Patch(':id/verify-kyc')
  @RequirePermissions('customers', 'approve')
  async verifyKyc(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBranchAccess(
      user,
      bankId,
      branchId,
      'customer records for this branch',
    );
    return await this.customerService.verifyKyc(id, user);
  }

  @Patch(':id/reject-kyc')
  @RequirePermissions('customers', 'reject')
  async rejectKyc(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectKycDto,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBranchAccess(
      user,
      bankId,
      branchId,
      'customer records for this branch',
    );
    return await this.customerService.rejectKyc(id, dto.reason, user);
  }

  /**
   * Sends a REJECTED customer back for another KYC review after the maker has
   * corrected whatever was wrong. Gated on its own 'resubmitKyc' action rather
   * than 'update' — see PermissionAction's own comment for why re-opening an
   * approver's decision is treated as a different kind of trust from editing
   * the customer's details.
   */
  @Patch(':id/resubmit-kyc')
  @RequirePermissions('customers', 'resubmitKyc')
  async resubmitKyc(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResubmitKycDto,
    @CurrentUser() user: UserEntity,
  ) {
    TenantScope.assertBranchAccess(
      user,
      bankId,
      branchId,
      'customer records for this branch',
    );
    return await this.customerService.resubmitKyc(id, dto.note, user);
  }

  @Get(':id/change-log')
  @RequirePermissions('customers', 'read')
  async getChangeLog(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    TenantScope.assertBranchAccess(user, bankId, branchId, 'customer records for this branch');
    const { data, total } = await this.customerService.getChangeLog(id, { limit, offset, dateFrom, dateTo });
    return { success: true, data, total };
  }
}

/**
 * Global "all customers" surface — no bankId/branchId in the path. A Super
 * Admin sees every bank's customers (optionally narrowed with ?bankId=), a
 * Bank Admin sees their own bank's customers across all branches. A
 * branch-scoped viewer (Branch Manager/Staff) is deliberately refused here —
 * they already have `customers:read`, but only for their OWN branch via the
 * nested route above; this endpoint's underlying query only ever scopes down
 * to a whole bank, which would over-expose sibling branches' customers to them.
 */
@ApiTags('Customer Management (Global)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('customers')
export class CustomersGlobalController {
  constructor(private readonly customerService: CustomersService) {}

  @Get()
  @RequirePermissions('customers', 'read')
  async findAll(
    @CurrentUser() user: UserEntity,
    @Query('bankId') bankId?: string,
    @Query('branchId') branchId?: string,
    @Query('isActive', new ParseBoolPipe({ optional: true }))
    isActive?: boolean,
    @Query('search') search?: string,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit?: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset?: number,
    @Query('kycStatus') kycStatus?: string,
    @Query('flag') flag?: string,
  ) {
    TenantScope.assertBankOrPlatformStaff(
      user,
      'The cross-bank customers view',
    );
    return await this.customerService.findAll(
      user,
      branchId,
      isActive,
      search,
      limit,
      offset,
      bankId,
      kycStatus,
      flag,
    );
  }

  /** Counts for head office's customer cards (whole bank, or one branch). */
  @Get('counts')
  @RequirePermissions('customers', 'read')
  async counts(
    @CurrentUser() user: UserEntity,
    @Query('branchId') branchId?: string,
  ) {
    TenantScope.assertBankOrPlatformStaff(user, 'The cross-bank customers view');
    if (!user.bankId) {
      throw new CodedBadRequestException('CUSTOMERS.BANK_ID_REQUIRED', 'Institutional Error: Target Bank ID is required.');
    }
    if (branchId && !/^[0-9a-f-]{36}$/i.test(branchId)) {
      throw new CodedBadRequestException('CUSTOMERS.BRANCH_REQUIRED', 'Operational Error: A Home Branch must be assigned.');
    }
    return this.customerService.listCounts(user.bankId, branchId || undefined);
  }
}
