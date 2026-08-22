import {
  Body,
  Controller,
  Post,
  Get,
  Query,
  Patch,
  Param,
  ParseBoolPipe,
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

  @Get('next')
  @RequirePermissions('number-ranges', 'read')
  @ApiOperation({ summary: 'Generate next formatted ID for a given type' })
  async getNext(
    @Query('type') type: string,
    @Query('bankId') queryBankId: string,
    @CurrentUser() user: UserEntity,
  ) {
    if (!type)
      throw new CodedBadRequestException(
        'NUMBER_RANGES.TYPE_REQUIRED_LABEL',
        'Sequence type (CUSTOMER, LOAN, etc.) is required.',
      );

    const targetBankId = TenantScope.resolveBankScope(
      user,
      queryBankId || user.bankId,
    );
    if (!targetBankId) {
      throw TenantScope.isPlatformUser(user)
        ? new CodedBadRequestException(
            'NUMBER_RANGES.PLATFORM_BANK_ID_REQUIRED',
            'Platform Owner: provide ?bankId=... to target a specific bank.',
          )
        : new CodedBadRequestException('NUMBER_RANGES.ACCOUNT_NOT_LINKED_TO_BANK', 'Your account is not linked to a bank.');
    }

    const nextId = await this.nrService.getNextNumber(targetBankId, type);
    return {
      success: true,
      data: { type: type.toUpperCase(), bankId: targetBankId, nextId },
    };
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
