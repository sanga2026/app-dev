import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { SupportAccessService } from './support-access.service';
import { CreateSupportAccessGrantDto } from './dto/create-support-access-grant.dto';
import { DenySupportAccessGrantDto } from './dto/deny-support-access-grant.dto';
import { ApproveSupportAccessGrantDto } from './dto/approve-support-access-grant.dto';
import { GrantListQueryDto } from './dto/grant-list-query.dto';
import { SkipPermissionCheck } from '../../common/decorators/skip-permission-check.decorator';
import { TenantScope } from '../../common/utils/tenant-scope.util';

/**
 * Break-glass access requests. Deliberately its own top-level resource
 * ('support-access' in the permission matrix) rather than folded into
 * 'banks' — a Bank Admin needs to see/revoke these for their own bank
 * without inheriting anything else 'banks' grants, and a platform caller's
 * ability to *request* one must not imply the ability to *approve* one.
 */
@ApiTags('Support Access')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller()
export class SupportAccessController {
  constructor(private readonly service: SupportAccessService) {}

  @Post('support-access')
  @RequirePermissions('support-access', 'create')
  @ApiOperation({ summary: 'Open a time-boxed support-access grant for one bank (platform-tier only)' })
  async create(@Body() dto: CreateSupportAccessGrantDto, @CurrentUser() user: UserEntity) {
    const grant = await this.service.create(user, dto);
    return { success: true, data: grant };
  }

  @Patch('support-access/:id/revoke')
  @RequirePermissions('support-access', 'update')
  @ApiOperation({ summary: 'Revoke an active support-access grant early' })
  async revoke(@Param('id') id: string, @CurrentUser() user: UserEntity) {
    const grant = await this.service.revoke(id, user);
    return { success: true, data: grant };
  }

  @Patch('support-access/:id/approve')
  @RequirePermissions('support-access', 'update')
  @ApiOperation({ summary: 'Approve a pending support-access request (bank-tier only — see SupportAccessService.assertBankDecider)' })
  async approve(
    @Param('id') id: string,
    @Body() dto: ApproveSupportAccessGrantDto,
    @CurrentUser() user: UserEntity,
  ) {
    const grant = await this.service.approve(id, user, dto?.note);
    return { success: true, data: grant };
  }

  @Patch('support-access/:id/deny')
  @RequirePermissions('support-access', 'update')
  @ApiOperation({ summary: 'Deny a pending support-access request (bank-tier only)' })
  async deny(
    @Param('id') id: string,
    @Body() dto: DenySupportAccessGrantDto,
    @CurrentUser() user: UserEntity,
  ) {
    const grant = await this.service.deny(id, user, dto.reason);
    return { success: true, data: grant };
  }

  @Post('support-access/:id/enter')
  @RequirePermissions('support-access', 'create')
  @ApiOperation({ summary: "Open the bank's own screens under an approved request (support view); recorded and the bank is told" })
  async enter(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    const grant = await this.service.enter(id, user);
    return { success: true, data: grant };
  }

  // Ownership is checked in the service; allowed from inside support view
  // (see SUPPORT_VIEW_ALLOWED_WRITES), where support-access is closed.
  @Post('support-access/:id/exit')
  @SkipPermissionCheck()
  @ApiOperation({ summary: 'Leave support view (recorded on the request)' })
  async exit(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return { success: true, data: await this.service.exit(id, user) };
  }

  @Get('support-access/:id/activity')
  @RequirePermissions('support-access', 'read')
  @ApiOperation({ summary: 'The request, its decision and every page opened under it' })
  async activity(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('kind') kind?: string,
  ) {
    const data = await this.service.activity(id, user, {
      limit: Number(limit),
      offset: Number(offset),
      kind,
    });
    return { success: true, data };
  }

  @Get('support-access/mine')
  @RequirePermissions('support-access', 'read')
  @ApiOperation({ summary: "The caller's own active support-access grants — powers the portal's active-grant banner" })
  async findMine(@CurrentUser() user: UserEntity) {
    const grants = await this.service.findMine(user);
    return { success: true, data: grants };
  }

  @Get('support-access/banks/:bankId/branches')
  @RequirePermissions('support-access', 'read')
  @ApiOperation({ summary: "Minimal {id,name} branch list for the request form's branch picker — see SupportAccessService.listBranchesForRequest" })
  async listBranchesForRequest(@Param('bankId') bankId: string, @Query('search') search?: string) {
    const branches = await this.service.listBranchesForRequest(bankId, search);
    return { success: true, data: branches };
  }

  @Get('support-access/mine/history')
  @RequirePermissions('support-access', 'read')
  @ApiOperation({ summary: "Every support-access grant the caller has ever requested, any status — the 'My Requests' page" })
  async findMineHistory(@CurrentUser() user: UserEntity, @Query() q: GrantListQueryDto) {
    const grants = await this.service.findMineHistory(user, q);
    return { success: true, data: grants };
  }

  @Get('banks/:bankId/support-access')
  @RequirePermissions('support-access', 'read')
  @ApiOperation({ summary: "List a bank's support-access grant history (bank-wide and branch-targeted alike)" })
  async findForBank(@Param('bankId') bankId: string, @CurrentUser() user: UserEntity, @Query() q: GrantListQueryDto) {
    TenantScope.assertBankAccess(user, bankId, 'this bank\'s support-access history');
    const grants = await this.service.findForBank(bankId, q);
    return { success: true, data: grants };
  }

  @Get('banks/:bankId/branches/:branchId/support-access')
  @RequirePermissions('support-access', 'read')
  @ApiOperation({ summary: "List the support-access grants targeting one specific branch — the Branch Manager's own queue" })
  async findForBranch(
    @Param('bankId') bankId: string,
    @Param('branchId') branchId: string,
    @CurrentUser() user: UserEntity,
    @Query() q: GrantListQueryDto,
  ) {
    TenantScope.assertBranchAccess(user, bankId, branchId, "this branch's support-access history");
    const grants = await this.service.findForBranch(bankId, branchId, q);
    return { success: true, data: grants };
  }
}
