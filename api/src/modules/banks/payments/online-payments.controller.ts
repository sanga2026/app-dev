import { PlatformMoney } from '../../../common/decorators/platform-money.decorator';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { IsBoolean, IsIn, IsNumber, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { UserEntity } from '../../users/entities/user.entity';
import { TenantScope } from '../../../common/utils/tenant-scope.util';
import { CodedBadRequestException, CodedForbiddenException } from '../../../common/utils/coded-exception.util';
import { OnlinePaymentService } from './online-payment.service';
import { GatewaySignatureError, ONLINE_PAY_MODES } from './payment-gateway';

export class StartOnlinePaymentDto {
  @IsIn(['INITIAL_DEPOSIT', 'RECURRING'])
  paymentType: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  amount?: number;

  @IsOptional()
  @IsIn(ONLINE_PAY_MODES as unknown as string[], { message: 'mode must be UPI, CREDIT_CARD, DEBIT_CARD, NETBANKING or WALLET.' })
  mode?: string;

  @IsOptional()
  @IsBoolean()
  remember?: boolean;

  /** Head office paying one of its branches' bills. */
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class RazorpayReturnDto {
  @IsUUID() orderId: string;
  @IsString() @MaxLength(100) razorpayOrderId: string;
  @IsString() @MaxLength(100) razorpayPaymentId: string;
  @IsString() @MaxLength(200) razorpaySignature: string;
}

export class RememberPayModeDto {
  @IsIn([...(ONLINE_PAY_MODES as unknown as string[]), 'CASH'])
  mode: string;
}

export class MockFinishDto {
  @IsUUID() orderId: string;
  @IsIn(['PAID', 'FAILED']) outcome: 'PAID' | 'FAILED';
}

/** The bank admin pays the platform's bills online (docs/payments.md). */
@ApiTags('Online payments')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks')
export class OnlinePaymentsController {
  constructor(private readonly svc: OnlinePaymentService) {}

  /**
   * The bank's own users pay, at head office or in a branch (billing is the
   * bank's; a branch only pays towards it). The platform records its own
   * receipts by hand.
   */
  private assertPayer(user: UserEntity, bankId: string) {
    if (TenantScope.isPlatformUser(user) || user.bankId !== bankId) {
      throw new CodedForbiddenException('PAYMENTS.BANK_ADMIN_ONLY', "Only this bank's own users can pay its bills online.");
    }
  }

  /**
   * Whose bill: a branch user pays their own branch's bill (plans per
   * branch), or the bank's while it is still on a bank-level plan; head
   * office pays the bank's bill, or any of its branches' when one is named.
   */
  private async billOwner(user: UserEntity, bankId: string, branchId?: string): Promise<string | null> {
    if (user.branchId) {
      if (branchId && branchId !== user.branchId) {
        throw new CodedForbiddenException('PAYMENTS.OWN_BRANCH_ONLY', "You can pay only your own branch's bill.");
      }
      return (await this.svc.hasBranchPlan(user.branchId)) ? user.branchId : null;
    }
    if (!branchId) return null;
    if (!(await this.svc.branchOfBank(branchId, bankId))) {
      throw new CodedForbiddenException('BANKS.NO_INSTITUTIONAL_LINK', 'Access Denied: No institutional link found.');
    }
    return branchId;
  }

  @Get(':id/subscription/pay-online')
  @PlatformMoney('read')
  @RequirePermissions('billing', 'read')
  @ApiOperation({ summary: 'Whether online payment is on, and what can be paid now' })
  async options(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity, @Query('branchId') branchId?: string) {
    if (!TenantScope.isPlatformUser(user) && user.bankId !== id) {
      throw new CodedForbiddenException('BANKS.NO_INSTITUTIONAL_LINK', 'Access Denied: No institutional link found.');
    }
    const owner = TenantScope.isPlatformUser(user)
      ? (branchId && (await this.svc.branchOfBank(branchId, id)) ? branchId : null)
      : await this.billOwner(user, id, branchId || undefined);
    return { success: true, data: await this.svc.options(id, user.id, owner) };
  }

  @Post(':id/subscription/pay-online')
  @PlatformMoney('update')
  @RequirePermissions('billing', 'pay')
  @ApiOperation({ summary: 'Start an online payment (deposit or bills)' })
  async start(@Param('id', ParseUUIDPipe) id: string, @Body() dto: StartOnlinePaymentDto, @CurrentUser() user: UserEntity, @Req() req: any) {
    this.assertPayer(user, id);
    const base = (process.env.PUBLIC_APP_URL || req.headers?.origin || 'http://localhost:4200').replace(/\/$/, '');
    const owner = await this.billOwner(user, id, dto.branchId);
    const page = user.branchId ? '/branch/subscription' : owner ? `/banks/${id}/branches/${owner}` : '/bank/subscription';
    return { success: true, data: await this.svc.start(id, user.id, dto, `${base}${page}`, user.branchId ?? null, owner) };
  }

  /** Keep this user's way to pay for next time (also for cash, which never goes online). */
  @Post(':id/subscription/pay-online/remember')
  @PlatformMoney('update')
  @RequirePermissions('billing', 'pay')
  @HttpCode(200)
  async remember(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RememberPayModeDto, @CurrentUser() user: UserEntity) {
    this.assertPayer(user, id);
    await this.svc.rememberMode(user.id, dto.mode);
    return { success: true };
  }

  @Get(':id/subscription/pay-online/:orderId')
  @PlatformMoney('read')
  @RequirePermissions('billing', 'read')
  async order(@Param('id', ParseUUIDPipe) id: string, @Param('orderId', ParseUUIDPipe) orderId: string, @CurrentUser() user: UserEntity) {
    if (!TenantScope.isPlatformUser(user) && user.bankId !== id) {
      throw new CodedForbiddenException('BANKS.NO_INSTITUTIONAL_LINK', 'Access Denied: No institutional link found.');
    }
    return { success: true, data: await this.svc.order(id, orderId) };
  }

  @Post(':id/subscription/pay-online/razorpay-return')
  @PlatformMoney('update')
  @RequirePermissions('billing', 'pay')
  async razorpayReturn(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RazorpayReturnDto, @CurrentUser() user: UserEntity) {
    this.assertPayer(user, id);
    return { success: true, data: await this.svc.razorpayReturn(id, dto) };
  }

  @Post(':id/subscription/pay-online/test-finish')
  @PlatformMoney('update')
  @RequirePermissions('billing', 'pay')
  @ApiOperation({ summary: 'Test gateway only: finish a checkout as paid or failed' })
  async mockFinish(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MockFinishDto, @CurrentUser() user: UserEntity) {
    this.assertPayer(user, id);
    return { success: true, data: await this.svc.mockFinish(id, dto.orderId, dto.outcome) };
  }
}

/**
 * Gateway webhooks. No sign-in: the gateway's signature over the exact
 * bytes is the proof (checked before anything is read or recorded).
 */
@ApiTags('Online payments')
@Controller('payments')
export class PaymentWebhooksController {
  constructor(private readonly svc: OnlinePaymentService) {}

  @Post('webhook/:provider')
  @SkipThrottle()
  @HttpCode(200)
  async webhook(@Param('provider') provider: string, @Req() req: any) {
    const raw: Buffer | undefined = req.rawBody;
    if (!raw?.length) throw new CodedBadRequestException('PAYMENTS.WEBHOOK_EMPTY', 'Empty webhook.');
    try {
      return await this.svc.webhook(String(provider).toLowerCase(), raw, req.headers ?? {});
    } catch (e) {
      if (e instanceof GatewaySignatureError) throw new CodedBadRequestException('PAYMENTS.BAD_SIGNATURE', 'Signature check failed.');
      throw e;
    }
  }
}
