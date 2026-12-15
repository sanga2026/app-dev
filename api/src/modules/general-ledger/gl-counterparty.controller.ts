import {
  Controller, Get, Post, Patch, Delete, Param, Body, Query, UseGuards, ParseUUIDPipe,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { GlCounterpartyService } from './gl-counterparty.service';
import {
  CreateCounterpartyDto, UpdateCounterpartyDto, OpenCounterpartyHeadsDto, AttachCounterpartyHeadsDto,
} from './dto/gl-counterparty.dto';

/**
 * The institutions a society banks with, and the ledger heads that exist
 * because of them.
 *
 * Gated on manageChart throughout, deliberately: recording an institution
 * opens ledger heads, and opening a head is the same act whether it is done
 * one at a time on the Chart tab or five at once here. Reading is on the
 * ordinary ledger read, since a teller looking at a schedule needs to know
 * whose deposit that head represents.
 */
@ApiTags('Ledger Counterparties')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/ledger/counterparties')
export class GlCounterpartyController {
  constructor(private readonly svc: GlCounterpartyService) {}

  @Get('roles')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: 'The roles a head can play in a relationship' })
  roles() {
    return this.svc.roles();
  }

  @Get()
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({ summary: 'Every institution, its heads, and what they hold' })
  list(@Param('bankId', ParseUUIDPipe) bankId: string, @CurrentUser() user: UserEntity) {
    return this.svc.list(bankId, user);
  }

  @Get('statement')
  @RequirePermissions('general-ledger', 'read')
  @ApiOperation({
    summary: 'Each institution\'s whole position as at a date — held, owed, earned and the net',
  })
  statement(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('asOn') asOn?: string,
  ) {
    return this.svc.statement(bankId, user, asOn);
  }

  @Post()
  @RequirePermissions('general-ledger', 'manageChart')
  @ApiOperation({ summary: 'Record a bank or society this society deals with' })
  create(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Body() dto: CreateCounterpartyDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.create(bankId, user, dto);
  }

  @Patch(':id')
  @RequirePermissions('general-ledger', 'manageChart')
  @ApiOperation({ summary: 'Correct an institution, or stand it down' })
  update(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCounterpartyDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.update(bankId, id, user, dto);
  }

  @Post(':id/heads')
  @RequirePermissions('general-ledger', 'manageChart')
  @ApiOperation({ summary: "Open this relationship's ledger heads — balance, deposit, shares, interest, loan" })
  openHeads(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OpenCounterpartyHeadsDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.openHeads(bankId, id, user, dto.roles);
  }

  @Post(':id/attach')
  @RequirePermissions('general-ledger', 'manageChart')
  @ApiOperation({ summary: 'Attribute heads that already exist to this institution' })
  attach(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AttachCounterpartyHeadsDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.attach(bankId, id, user, dto.links);
  }

  @Delete(':id')
  @RequirePermissions('general-ledger', 'manageChart')
  @ApiOperation({ summary: 'Remove an institution — its ledger heads are kept, just no longer attributed' })
  remove(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.remove(bankId, id, user);
  }
}
