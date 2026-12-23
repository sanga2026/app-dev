import { PlatformMoney } from '../../../common/decorators/platform-money.decorator';
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsNumber, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { UserEntity } from '../../users/entities/user.entity';
import { TenantScope } from '../../../common/utils/tenant-scope.util';
import { CodedForbiddenException } from '../../../common/utils/coded-exception.util';
import { PlatformPaymentsService } from './platform-payments.service';
import { OnlinePaymentService } from './online-payment.service';

export class RefundDto {
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) amount: number;
  @IsString() @MinLength(5) @MaxLength(300) reason: string;
  @IsOptional() @IsIn(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER']) method?: string;
  @IsOptional() @IsString() @MaxLength(100) reference?: string;
}

/** Platform: every bank's payments, online attempts and refunds (docs/payments.md). */
@ApiTags('Platform payments')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('platform-payments')
export class PlatformPaymentsController {
  constructor(private readonly svc: PlatformPaymentsService, private readonly online: OnlinePaymentService) {}

  private platform(user: UserEntity) {
    if (!TenantScope.isPlatformUser(user)) throw new CodedForbiddenException('PAYMENTS.PLATFORM_ONLY', 'Only the platform team can see every payment.');
  }

  @Get('gateway')
  @PlatformMoney('read')
  @RequirePermissions('banks', 'read')
  @ApiOperation({ summary: 'Which payment gateway is on (no keys shown)' })
  async gateway(@CurrentUser() user: UserEntity) {
    this.platform(user);
    const g = this.online.gateway();
    const enabled = await this.online.switchedOn();
    // What is still missing before real money can be taken (never the keys themselves).
    const env = process.env;
    const webhookSecretSet = g?.name === 'razorpay' ? !!env.RAZORPAY_WEBHOOK_SECRET : g?.name === 'stripe' ? !!env.STRIPE_WEBHOOK_SECRET : false;
    const publicUrlSet = !!env.PUBLIC_APP_URL;
    const checks = {
      gatewayChosen: !!g && g.name !== 'mock',
      liveKeys: !!g && g.name !== 'mock' && !g.testMode,
      webhookSecret: webhookSecretSet,
      publicUrl: publicUrlSet,
      switchedOn: enabled,
    };
    return { success: true, data: { provider: g?.name ?? null, testMode: g?.testMode ?? false, enabled,
      webhookPath: `/api/v1/payments/webhook/${g && g.name !== 'mock' ? g.name : 'razorpay'}`, checks,
      live: Object.values(checks).every(Boolean) } };
  }

  @Get()
  @PlatformMoney('read')
  @RequirePermissions('banks', 'read')
  list(@Query() q: any, @CurrentUser() user: UserEntity) {
    this.platform(user);
    return this.svc.payments(q).then((data) => ({ success: true, data }));
  }

  @Get('online')
  @PlatformMoney('read')
  @RequirePermissions('banks', 'read')
  orders(@Query() q: any, @CurrentUser() user: UserEntity) {
    this.platform(user);
    return this.svc.orders(q).then((data) => ({ success: true, data }));
  }

  @Get('online/:id')
  @PlatformMoney('read')
  @RequirePermissions('banks', 'read')
  orderDetail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    this.platform(user);
    return this.svc.orderDetail(id).then((data) => ({ success: true, data }));
  }

  @Get('payment/:id')
  @PlatformMoney('read')
  @RequirePermissions('banks', 'read')
  paymentDetail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: UserEntity) {
    this.platform(user);
    return this.svc.paymentDetail(id).then((data) => ({ success: true, data }));
  }

  @Get('refunds')
  @PlatformMoney('read')
  @RequirePermissions('banks', 'read')
  refunds(@Query() q: any, @CurrentUser() user: UserEntity) {
    this.platform(user);
    return this.svc.refunds(q).then((data) => ({ success: true, data }));
  }

  @Post(':paymentId/refund')
  @PlatformMoney('update')
  @RequirePermissions('banks', 'update')
  @ApiOperation({ summary: 'Refund unused money on a payment (platform only)' })
  refund(@Param('paymentId', ParseUUIDPipe) id: string, @Body() dto: RefundDto, @CurrentUser() user: UserEntity) {
    this.platform(user);
    return this.svc.refund(id, dto, user.id);
  }
}
