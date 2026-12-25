import {
  Body,
  Controller,
  Post,
  Get,
  Query,
  Patch,
  Param,
  ParseBoolPipe,
  ParseUUIDPipe,
  UseGuards,
  Logger,
  HttpStatus,
  HttpCode,
} from '@nestjs/common';
import { CodedBadRequestException } from '../../common/utils/coded-exception.util';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { NumberRangeService } from './number-range.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { UserEntity } from '../users/entities/user.entity';
import { CreateNumberRangeDto } from './dto/create-number-range.dto';
import { UpdateNumberRangeDto } from './dto/update-number-range.dto';

@ApiTags('Number Ranges')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('number-ranges')
export class NumberRangeController {
  private readonly logger = new Logger(NumberRangeController.name);

  constructor(private readonly nrService: NumberRangeService) {}

  /** What the next number of a kind will look like — never uses one up. */
  @Get('next')
  @RequirePermissions('number-ranges', 'read')
  @ApiOperation({ summary: 'Preview the next number of a kind (does not use it up)' })
  async getNext(
    @Query('type') type: string,
    @Query('bankId') queryBankId: string,
    @Query('branchId') branchId: string,
    @CurrentUser() user: UserEntity,
  ) {
    if (!type)
      throw new CodedBadRequestException(
        'NUMBER_RANGES.TYPE_REQUIRED_LABEL',
        'Sequence type (CUSTOMER, LOAN, etc.) is required.',
      );
    return this.nrService.previewNext(user, queryBankId, type, branchId || user.branchId || undefined);
  }

  /** A branch's number series, what each has issued and will issue next. */
  @Get('branch/:branchId')
  @RequirePermissions('number-ranges', 'read')
  async forBranch(
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Query('bankId') bankId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.nrService.listForBranch(user, bankId, branchId);
  }

  /** Make every missing series of a branch in one step. */
  @Post('branch/:branchId/setup')
  @RequirePermissions('number-ranges', 'create')
  @HttpCode(HttpStatus.CREATED)
  async setupBranch(
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body('bankId') bankId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.nrService.setupBranchRanges(user, bankId, branchId);
  }

  /** Head office's own series (branch codes, head-office ledger numbers). */
  @Get('head-office')
  @RequirePermissions('number-ranges', 'read')
  async forHeadOffice(@Query('bankId') bankId: string, @CurrentUser() user: UserEntity) {
    return this.nrService.listForHeadOffice(user, bankId);
  }

  @Get()
  @RequirePermissions('number-ranges', 'read')
  @ApiOperation({ summary: 'List number ranges (scoped to bank)' })
  async findAll(
    @Query('bankId') bankId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.nrService.findAllByBank(user, bankId);
  }

  @Get(':id')
  @RequirePermissions('number-ranges', 'read')
  async findOne(@Param('id') id: string, @CurrentUser() user: UserEntity) {
    return await this.nrService.findOne(id, user);
  }

  @Post('bootstrap')
  @RequirePermissions('number-ranges', 'create')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      "Auto-create this bank's missing core sequences (Customer, Branch, Loan, Loan Account, Savings) with default values",
  })
  async bootstrap(
    @Body('bankId') bankId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.nrService.bootstrapDefaults(bankId, user);
  }

  @Post()
  @RequirePermissions('number-ranges', 'create')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a new number range sequence for a bank' })
  async create(
    @Body() dto: CreateNumberRangeDto,
    @CurrentUser() user: UserEntity,
  ) {
    const resolvedBankId = TenantScope.resolveBankScope(user, dto.bankId);
    if (!resolvedBankId) throw new CodedBadRequestException('NUMBER_RANGES.BANK_ID_REQUIRED_CREATE', 'bankId is required.');
    return await this.nrService.create(
      { ...dto, bankId: resolvedBankId },
      user,
    );
  }

  @Patch(':id')
  @RequirePermissions('number-ranges', 'update')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateNumberRangeDto,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.nrService.update(id, dto, user);
  }

  @Patch(':id/status')
  @RequirePermissions('number-ranges', 'update')
  async toggleStatus(
    @Param('id') id: string,
    @Body('isActive', ParseBoolPipe) isActive: boolean,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.nrService.toggleStatus(id, isActive, user);
  }
}
