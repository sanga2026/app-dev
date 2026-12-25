import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { PigmyService } from './pigmy.service';
import { CollectPigmyDto, PigmyAccountsQuery, PigmyCollectionsQuery } from './dto/pigmy.dto';

// Uses the `accounting` permission a teller already holds for counter
// deposits: a door-step pigmy collection is the same job done in the field.
@ApiTags('Pigmy Collection')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/pigmy')
export class PigmyController {
  constructor(private readonly svc: PigmyService) {}

  @Get('summary')
  @RequirePermissions('accounting', 'read')
  @ApiOperation({ summary: "Today's collections: mine, the branch's, per agent, and the last 7 days" })
  summary(@Param('bankId', ParseUUIDPipe) bankId: string, @CurrentUser() user: UserEntity, @Query('branchId') branchId?: string) {
    return this.svc.summary(bankId, user, branchId);
  }

  @Get('accounts')
  @RequirePermissions('accounting', 'read')
  @ApiOperation({ summary: "The branch's active pigmy accounts, not-yet-collected first" })
  accounts(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query() query: PigmyAccountsQuery,
    @Query('branchId') branchId?: string,
  ) {
    return this.svc.listAccounts(bankId, user, query, branchId);
  }

  @Get('offline-members')
  @RequirePermissions('accounting', 'read')
  @ApiOperation({ summary: "Every active pigmy member of the branch, light, for the phone's offline list" })
  offlineMembers(@Param('bankId', ParseUUIDPipe) bankId: string, @CurrentUser() user: UserEntity, @Query('branchId') branchId?: string) {
    return this.svc.offlineMembers(bankId, user, branchId);
  }

  @Get('accounts/:accountId')
  @RequirePermissions('accounting', 'read')
  @ApiOperation({ summary: 'One pigmy member: customer details, money held, collection totals, latest 10' })
  member(@Param('bankId', ParseUUIDPipe) bankId: string, @Param('accountId', ParseUUIDPipe) accountId: string, @CurrentUser() user: UserEntity) {
    return this.svc.member(bankId, user, accountId);
  }

  @Get('agents')
  @RequirePermissions('accounting', 'read')
  @ApiOperation({ summary: 'Staff of the branch who can be a collecting agent (active, can take collections)' })
  agents(@Param('bankId', ParseUUIDPipe) bankId: string, @CurrentUser() user: UserEntity, @Query('branchId') branchId?: string) {
    return this.svc.agents(bankId, user, branchId);
  }

  @Get('collections')
  @RequirePermissions('accounting', 'read')
  @ApiOperation({ summary: 'Collections for a day or one account, newest first' })
  collections(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query() query: PigmyCollectionsQuery,
    @Query('branchId') branchId?: string,
  ) {
    return this.svc.list(bankId, user, query, branchId);
  }

  @Get('collections/:id')
  @RequirePermissions('accounting', 'read')
  @ApiOperation({ summary: 'One collection receipt' })
  receipt(@Param('bankId', ParseUUIDPipe) bankId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    return this.svc.receipt(bankId, user, id);
  }

  @Post('collections')
  @RequirePermissions('accounting', 'create')
  @ApiOperation({ summary: 'Take a door-step collection (posts a cash deposit to the pigmy account)' })
  collect(@Param('bankId', ParseUUIDPipe) bankId: string, @CurrentUser() user: UserEntity, @Body() dto: CollectPigmyDto) {
    return this.svc.collect(bankId, user, dto);
  }
}
