import { Body, Controller, ForbiddenException, Get, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { IsEmail, IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../../modules/auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../modules/access-control/guards/permissions.guard';
import { RequirePermissions } from '../decorators/require-permissions.decorator';
import { CurrentUser } from '../decorators/current-user.decorator';
import { UserEntity } from '../../modules/users/entities/user.entity';
import { MailService } from '../mail/mail.service';
import { SmsWhatsappService } from '../sms-whatsapp/sms-whatsapp.service';
import { GlobalSettingsService } from '../../modules/global-settings/global-settings.service';

export class TestMessageDto {
  @IsIn(['EMAIL', 'SMS', 'WHATSAPP'])
  channel!: 'EMAIL' | 'SMS' | 'WHATSAPP';

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  /** +91XXXXXXXXXX or 10 digits. */
  @IsOptional()
  @IsString()
  @Matches(/^\+?\d{10,15}$/)
  phone?: string;
}

/**
 * "Is email/SMS actually working?" — for the platform owner, before a bank
 * relies on it. Status never reveals secrets (no passwords, keys, or full
 * sender credentials), only whether each piece is set and the last result.
 */
@Controller('platform/messaging')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class MessagingController {
  constructor(
    private readonly mail: MailService,
    private readonly sms: SmsWhatsappService,
    private readonly settings: GlobalSettingsService,
  ) {}

  private assertPlatform(user: UserEntity) {
    if (user.bankId) throw new ForbiddenException('Only the platform team can check messaging.');
  }

  @Get('status')
  @RequirePermissions('global-settings', 'read')
  async status(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    const s = await this.settings.getAllSettings();
    return {
      success: true,
      data: {
        email: { ...this.mail.status(), enabled: s['EMAIL_NOTIFICATIONS_ENABLED'] !== false },
        sms: { ...this.sms.smsStatus(), enabled: s['SMS_NOTIFICATIONS_ENABLED'] !== false },
        whatsapp: { ...this.sms.whatsappStatus(), enabled: s['WHATSAPP_NOTIFICATIONS_ENABLED'] !== false },
      },
    };
  }

  /** Re-checks the mail server sign-in without sending anything. */
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('global-settings', 'update')
  async verifyEmail(@CurrentUser() user: UserEntity) {
    this.assertPlatform(user);
    const ok = await this.mail.verify();
    return { success: ok, data: this.mail.status() };
  }

  /** Sends one test message. Defaults to the signed-in owner's own email /
   * phone, so a test can't be used to message strangers in bulk (and the
   * route is rate limited like every other). */
  @Post('test')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('global-settings', 'update')
  async test(@CurrentUser() user: UserEntity, @Body() dto: TestMessageDto) {
    this.assertPlatform(user);
    const text = `Test message from Banking OS, sent ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}. If you can read this, ${dto.channel.toLowerCase()} delivery works.`;
    let ok = false;
    let to: string | null = null;
    if (dto.channel === 'EMAIL') {
      to = dto.email ?? user.email ?? null;
      if (to) ok = await this.mail.send(to, 'Banking OS — test email', text);
    } else {
      to = dto.phone ?? user.phoneNumber ?? null;
      if (to && !to.startsWith('+') && to.length === 10) to = `+91${to}`;
      const templated = { purpose: 'TEST' as const, vars: ['Banking OS'] };
      if (to) ok = dto.channel === 'SMS' ? await this.sms.sendSms(to, text, templated) : await this.sms.sendWhatsapp(to, text, templated);
    }
    return {
      success: ok,
      data: {
        channel: dto.channel,
        to,
        delivered: ok,
        reason: !to ? 'No address to send to.' : ok ? null : dto.channel === 'EMAIL' ? this.mail.status().lastError : 'The provider refused it or it is not configured — see the API log.',
      },
    };
  }
}
