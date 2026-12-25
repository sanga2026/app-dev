import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { CashCountsService } from './cash-counts.service';
import { CreateCashCountDto, ListCashCountsQuery } from './dto/cash-count.dto';

// Uses the `accounting` permission tellers already hold for deposits and
// withdrawals: counting the drawer is part of the same counter job.
@ApiTags('Cash Count')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/cash-counts')
export class CashCountsController {
  constructor(private readonly svc: CashCountsService) {}

  @Get('today')
  @RequirePermissions('accounting', 'read')
  @ApiOperation({ summary: "Denominations, the Cash in Hand balance now, and today's last count" })
  today(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('branchId') branchId?: string,
  ) {
    return this.svc.today(bankId, user, branchId);
  }

  @Get()
  @RequirePermissions('accounting', 'read')
  @ApiOperation({ summary: 'Earlier cash counts for a branch, newest first' })
  list(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query() query: ListCashCountsQuery,
  ) {
    return this.svc.list(bankId, user, query);
  }

  @Post()
  @RequirePermissions('accounting', 'create')
  @ApiOperation({ summary: 'Save a note-by-note count of the drawer' })
  create(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Body() dto: CreateCashCountDto,
  ) {
    return this.svc.create(bankId, user, dto);
  }
}
