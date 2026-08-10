import {
  Controller,
  Post,
  Body,
  Param,
  Get,
  Patch,
  Delete,
  Query,
  ParseBoolPipe,
  DefaultValuePipe,
  ParseIntPipe,
  ParseUUIDPipe,
  Logger,
  HttpStatus,
  HttpCode,
  UseGuards,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { BranchesService } from './branches.service';
import { UsersService } from '../users/users.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { UserEntity } from '../users/entities/user.entity';
import { CreateBranchDto } from './dto/create-branch.dto';
import { UpdateBranchDto } from './dto/update-branch.dto';
import { CreateUserDto } from '../users/dto/create-user.dto';

@ApiTags('Branch Management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/branches')
export class BranchesController {
  private readonly logger = new Logger(BranchesController.name);

  constructor(
    private readonly branchService: BranchesService,
    @Inject(forwardRef(() => UsersService))
    private readonly usersService: UsersService,
  ) {}

  @Post()
  @RequirePermissions('branches', 'create')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Provision a new physical or digital branch' })
  async create(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Body() dto: CreateBranchDto,
    @CurrentUser() user: UserEntity,
  ) {
    this.logger.log(`[BRANCH_ONBOARDING] ${user.email} for Bank: ${bankId}`);
    return await this.branchService.create(bankId, dto, user);
  }

  @Get()
  @RequirePermissions('branches', 'read')
  @ApiOperation({ summary: 'List all branches under a specific tenant bank' })
  async findAllByBank(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('search') search: string,
    @CurrentUser() user: UserEntity,
    @Query('isActive', new ParseBoolPipe({ optional: true }))
    isActive?: boolean,
  ) {
    return await this.branchService.findAllByBank(bankId, user, {
      limit,
      offset,
      search,
      isActive,
    });
  }

  @Get(':branchId')
  @RequirePermissions('branches', 'read')
  @ApiOperation({ summary: 'Fetch specific branch metadata' })
  async findOne(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.branchService.findOne(bankId, branchId, user);
  }

  @Patch(':branchId')
  @RequirePermissions('branches', 'update')
  @ApiOperation({ summary: 'Update branch address or contact details' })
  async update(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: UpdateBranchDto,
    @CurrentUser() user: UserEntity,
  ) {
    // bankId/ifsc are immutable for every caller — see BranchesService
    // .update()'s `immutableFields` check, which is the sole enforcement
    // point now (nothing pre-stripped here — see update-branch.dto.ts for
    // why stripping fields before the service ran made the service's own
    // check unreachable).
    return await this.branchService.update(bankId, branchId, dto, user);
  }

  @Patch(':branchId/status')
  @RequirePermissions('branches', 'update')
  @ApiOperation({ summary: 'Suspend or activate branch operations' })
  async toggleStatus(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body('isActive', ParseBoolPipe) isActive: boolean,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.branchService.updateStatus(
      bankId,
      branchId,
      isActive,
      user,
    );
  }

  @Delete(':branchId')
  @RequirePermissions('branches', 'delete')
  @ApiOperation({ summary: 'Permanently delete a branch' })
  async delete(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.branchService.delete(bankId, branchId, user);
  }

  @Get(':branchId/staff')
  @RequirePermissions('users', 'read')
  @ApiOperation({ summary: 'Fetch personnel assigned to this branch' })
  async getBranchStaff(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('search') search?: string,
    @Query('isManager') isManager?: string,
    @Query('isActive', new ParseBoolPipe({ optional: true }))
    isActive?: boolean,
  ) {
    TenantScope.assertBranchAccess(
      user,
      bankId,
      branchId,
      'staff for this branch',
    );
    return await this.usersService.findBranchUsers(bankId, branchId, {
      limit,
      offset,
      search,
      isManager: isManager === 'true' ? true : undefined,
      isActive,
    });
  }

  @Post(':branchId/staff')
  @RequirePermissions('users', 'create')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Provision a new staff member at the branch level' })
  async provisionBranchStaff(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: CreateUserDto,
    @CurrentUser() requester: UserEntity,
  ) {
    TenantScope.assertBranchAccess(
      requester,
      bankId,
      branchId,
      'staff for this branch',
    );
    dto.bankId = bankId;
    (dto as any).branchId = branchId;
    return await this.usersService.createUser(dto, requester);
  }
}

/**
 * Global "all branches" surface — no bankId in the path. A Super Admin sees
 * every bank's branches (optionally narrowed with ?bankId=), a Bank Admin
 * sees their own bank's branches. A branch-scoped viewer (Branch Manager/
 * Staff) is refused here — they only ever have the one branch they're
 * already assigned to, so a cross-branch list has nothing to offer them.
 * Branch creation itself still goes through the nested
 * `POST /banks/:bankId/branches` route above — the frontend picks a bank
 * first, then submits there — so this controller stays read-only.
 */
@ApiTags('Branch Management (Global)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('branches')
export class BranchesGlobalController {
  constructor(private readonly branchService: BranchesService) {}

  @Get()
  @RequirePermissions('branches', 'read')
  @ApiOperation({
    summary:
      'List branches across banks (platform) or across one bank (bank admin)',
  })
  async findAll(
    @CurrentUser() user: UserEntity,
    @Query('bankId') bankId?: string,
    @Query('search') search?: string,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit?: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset?: number,
    @Query('isActive', new ParseBoolPipe({ optional: true }))
    isActive?: boolean,
  ) {
    TenantScope.assertBankOrPlatformStaff(user, 'The cross-bank branches view');
    return await this.branchService.findAllGlobal(user, {
      limit: limit ?? 20,
      offset: offset ?? 0,
      search,
      bankIdFilter: bankId,
      isActive,
    });
  }
}
