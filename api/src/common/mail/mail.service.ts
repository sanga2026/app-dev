import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

/**
 * Minimal SMTP sender, config-driven off the MAIL_* vars already present in
 * .env.example. No queue/retry — used for low-volume, best-effort
 * notification mail (currently: delivering a platform-issued temporary
 * password to its owner instead of returning it in the API response — see
 * UsersService.resetPasswordForUser()). Callers must treat send() failures
 * as non-fatal to the calling operation and decide their own fallback.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter: nodemailer.Transporter | null = null;

  constructor(private readonly config: ConfigService) {
    const host = this.config.get<string>('MAIL_HOST');
    const user = this.config.get<string>('MAIL_USER');
    // No host/user configured (e.g. local dev) — leave transporter null;
    // send() logs and reports failure rather than throwing, so callers in a
    // security-sensitive path (never expose the secret another way) still
    // behave correctly with mail delivery entirely absent.
    if (!host || !user) return;
    this.transporter = nodemailer.createTransport({
      host,
      port: this.config.get<number>('MAIL_PORT', 587),
      secure: this.config.get<string>('MAIL_SECURE') === 'true',
      auth: { user, pass: this.config.get<string>('MAIL_PASS') },
    });
  }

  async send(to: string, subject: string, text: string, html?: string): Promise<boolean> {
    if (!this.transporter) {
      this.logger.warn(
        `Mail not configured (MAIL_HOST/MAIL_USER unset) — could not send "${subject}" to ${to}.`,
      );
      return false;
    }
    try {
      const info = await this.transporter.sendMail({
        from: this.config.get<string>('MAIL_FROM', 'noreply@banking-os.com'),
        to,
        subject,
        text,
        ...(html ? { html } : {}),
      });
      // Ethereal (the dev-only fake SMTP catcher this app is configured
      // against — real mail never leaves the system) hands back a
      // per-message preview link. Logging it means checking a sent email
      // during testing is a copy-paste from the API log, not a trip to
      // ethereal.email's own dashboard. No-ops (returns false) against a
      // real SMTP provider, so this is safe to leave in unconditionally.
      const previewUrl = nodemailer.getTestMessageUrl(info);
      if (previewUrl) this.logger.log(`Mail preview ("${subject}" to ${to}): ${previewUrl}`);
      return true;
    } catch (err) {
      this.logger.error(`Failed to send mail "${subject}" to ${to}: ${err}`);
      return false;
    }
  }
}
