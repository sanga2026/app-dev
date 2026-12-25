import { Controller, Get, Post, Patch, Delete, Body, Param, Query, ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { InvestmentsService } from './investments.service';
import {
  CreateInvestmentDto, RecordInterestDto, CloseInvestmentDto,
  UpdateInvestmentDto, WithdrawInvestmentDto, AddMoneyDto, AccrueInterestDto,
  RedeemInvestmentDto, RenewInvestmentDto, AddInstitutionDto, ListInvestmentsQuery,
} from './dto/investment.dto';

/**
 * The society's own investments — its money placed with other institutions.
 *
 * A separate resource from `general-ledger` on purpose: reading the books and
 * committing the society's funds to a five-year deposit are different levels
 * of trust, and a bookkeeper who prints statements has no business placing
 * money with the apex bank.
 */
@ApiTags('Investments')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/investments')
export class InvestmentsController {
  constructor(private readonly svc: InvestmentsService) {}

  @Get()
  @RequirePermissions('investments', 'read')
  @ApiOperation({ summary: "Where the society's own money is placed, and what it has earned" })
  list(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    // branchId is ignored for a branch user, who is pinned to their own branch server-side.
    @Query() q: ListInvestmentsQuery,
  ) {
    return this.svc.list(bankId, user, q.status, q.branchId, q);
  }

  @Get('reconcile')
  @RequirePermissions('investments', 'read')
  @ApiOperation({ summary: 'Do the investment heads in the books equal the register?' })
  reconcile(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('branchId') branchId?: string,
  ) {
    return this.svc.reconcile(bankId, user, branchId);
  }

  @Get('institutions')
  @RequirePermissions('investments', 'read')
  @ApiOperation({ summary: 'Institutions money can be placed with (the ledger institution list)' })
  institutionOptions(@Param('bankId', ParseUUIDPipe) bankId: string, @CurrentUser() user: UserEntity) {
    return this.svc.institutionOptions(bankId, user);
  }

  @Post('institutions')
  @RequirePermissions('investments', 'create')
  @ApiOperation({ summary: 'Record a new institution from the investments page' })
  addInstitution(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Body() dto: AddInstitutionDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.addInstitution(bankId, user, dto);
  }

  // Declared BEFORE :id — Nest matches in order, and 'funds' would otherwise
  // be swallowed by the uuid param and rejected by ParseUUIDPipe.
  @Get('funds')
  @RequirePermissions('investments', 'read')
  @ApiOperation({
    summary: 'What is actually available to invest — bank balance and cash in hand',
    description:
      'Scoped to the branch the caller belongs to, the same scope a placement would post to. '
      + 'Both are asset heads, so the figure is what the books say the society holds.',
  })
  funds(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @CurrentUser() user: UserEntity,
    @Query('branchId') branchId?: string,
  ) {
    return this.svc.funds(bankId, user, branchId);
  }

  @Get(':id')
  @RequirePermissions('investments', 'read')
  @ApiOperation({ summary: 'One investment' })
  get(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.get(bankId, id, user);
  }

  @Get(':id/history')
  @RequirePermissions('investments', 'read')
  @ApiOperation({ summary: 'Every ledger entry this investment has made' })
  history(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.history(bankId, id, user);
  }

  @Post()
  @RequirePermissions('investments', 'create')
  @ApiOperation({ summary: 'Place money with another institution — posts Dr Investments, Cr Bank/Cash' })
  create(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Body() dto: CreateInvestmentDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.create(bankId, user, dto);
  }

  @Patch(':id')
  @RequirePermissions('investments', 'update')
  @ApiOperation({
    summary: 'Correct the record — counterparty, reference, rate, maturity, notes',
    description:
      'Descriptive fields only. The principal and the date the money was placed are what the '
      + 'ledger posted, so they are corrected by withdrawing the investment and placing it again.',
  })
  update(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateInvestmentDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.update(bankId, id, user, dto);
  }

  @Delete(':id')
  @RequirePermissions('investments', 'delete')
  @ApiOperation({
    summary: 'Withdraw an investment recorded in error — reverses the placing entry',
    description:
      'For a row that should never have existed. Not for money coming back, which is /close. '
      + 'Refused once interest has been received or the investment has been realised.',
  })
  withdraw(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: WithdrawInvestmentDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.withdraw(bankId, id, user, dto.reason);
  }

  @Post(':id/interest')
  @RequirePermissions('investments', 'update')
  @ApiOperation({ summary: 'Record interest received — posts Dr Bank/Cash, Cr Interest on Investments' })
  interest(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordInterestDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.recordInterest(bankId, id, user, dto);
  }

  @Post(':id/close')
  @RequirePermissions('investments', 'update')
  @ApiOperation({
    summary: 'The money comes back — principal against Investments, anything above it as income',
  })
  close(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CloseInvestmentDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.close(bankId, id, user, dto);
  }

  @Post(':id/add')
  @RequirePermissions('investments', 'update')
  @ApiOperation({ summary: 'More money into it — a top-up, an RD instalment, more shares or units' })
  addMoney(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddMoneyDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.addMoney(bankId, id, user, dto);
  }

  @Post(':id/accrue')
  @RequirePermissions('investments', 'update')
  @ApiOperation({ summary: 'Book interest earned but not yet received — Dr Interest Accrued, Cr income' })
  accrue(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AccrueInterestDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.accrue(bankId, id, user, dto);
  }

  @Post(':id/redeem')
  @RequirePermissions('investments', 'update')
  @ApiOperation({ summary: 'Take part of it out — profit or loss over cost booked separately' })
  redeem(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RedeemInvestmentDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.redeem(bankId, id, user, dto);
  }

  @Post(':id/renew')
  @RequirePermissions('investments', 'update')
  @ApiOperation({ summary: 'Renew at maturity — old one closed and new one placed in one entry' })
  renew(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RenewInvestmentDto,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.renew(bankId, id, user, dto);
  }
}
