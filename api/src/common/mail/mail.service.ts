import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

export interface MailStatus {
  configured: boolean;
  host: string | null;
  from: string | null;
  /** Result of the last connection check (at start-up or on request). */
  verified: boolean | null;
  checkedAt: string | null;
  lastError: string | null;
}

/**
 * SMTP sender, config-driven off the MAIL_* vars (any provider: Amazon SES,
 * Zoho, Brevo, Google Workspace, Microsoft 365 — see deploy/MESSAGING.md).
 * Best-effort: send() never throws, returns false on failure, and callers
 * decide their own fallback. One retry on a temporary failure (connection
 * dropped, server busy, 4xx greylisting).
 *
 * At start-up the connection and login are checked once and the result is
 * logged — a wrong password shows up in the first seconds of a deploy, not
 * when the first bank's welcome email silently fails to arrive.
 */
@Injectable()
export class MailService implements OnApplicationBootstrap {
  private readonly logger = new Logger(MailService.name);
  private transporter: nodemailer.Transporter | null = null;
  private readonly host: string | null;
  private readonly from: string;
  private state: Pick<MailStatus, 'verified' | 'checkedAt' | 'lastError'> = {
    verified: null,
    checkedAt: null,
    lastError: null,
  };

  constructor(private readonly config: ConfigService) {
    const clean = (k: string) => {
      const v = this.config.get<string>(k)?.trim();
      return v && !v.startsWith('<') ? v : undefined;
    };
    const host = clean('MAIL_HOST');
    const user = clean('MAIL_USER');
    const address = clean('MAIL_FROM') ?? 'noreply@banking-os.com';
    const name = clean('MAIL_FROM_NAME');
    this.from = name ? `"${name.replace(/"/g, '')}" <${address}>` : address;
    this.host = host ?? null;
    // No host/user configured (e.g. local dev) — leave transporter null;
    // send() logs and reports failure rather than throwing, so callers in a
    // security-sensitive path (never expose the secret another way) still
    // behave correctly with mail delivery entirely absent.
    if (!host || !user) return;
    const port = Number(this.config.get<string>('MAIL_PORT') ?? 587);
    this.transporter = nodemailer.createTransport({
      host,
      port,
      // 465 = TLS from the first byte; 587/25 = STARTTLS (required, below).
      secure: this.config.get<string>('MAIL_SECURE') === 'true' || port === 465,
      requireTLS: port !== 465 && port !== 25,
      auth: { user, pass: this.config.get<string>('MAIL_PASS') },
      // A mail server that is slow or refusing must fail fast. Without these
      // nodemailer waits minutes, and onboarding a bank sat behind it until
      // the database closed its idle transaction and the whole thing 500'd.
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }

  onApplicationBootstrap() {
    if (!this.transporter) {
      this.logger.warn('Email is NOT configured (MAIL_HOST/MAIL_USER unset) — welcome emails and reminders will not be sent.');
      return;
    }
    // Not awaited: start-up must not wait on a mail server.
    this.logger.log(`Checking email sign-in at ${this.host}…`);
    void this.verify().then((ok) =>
      ok
        ? this.logger.log(`Email ready — signed in to ${this.host} as sender ${this.from}.`)
        : this.logger.error(`Email check FAILED against ${this.host}: ${this.state.lastError}. Emails will not arrive until MAIL_* is fixed.`),
    );
  }

  /** Connects and signs in to the mail server without sending anything. */
  async verify(): Promise<boolean> {
    if (!this.transporter) return false;
    try {
      // verify() has no overall deadline of its own.
      await Promise.race([
        this.transporter.verify(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('no answer from the mail server within 20 s')), 20_000)),
      ]);
      this.state = { verified: true, checkedAt: new Date().toISOString(), lastError: null };
      return true;
    } catch (err) {
      this.state = { verified: false, checkedAt: new Date().toISOString(), lastError: this.describe(err) };
      return false;
    }
  }

  status(): MailStatus {
    return {
      configured: !!this.transporter,
      host: this.host,
      from: this.transporter ? this.from : null,
      ...this.state,
    };
  }

  async send(to: string, subject: string, text: string, html?: string): Promise<boolean> {
    if (!this.transporter) {
      this.logger.warn(`Mail not configured (MAIL_HOST/MAIL_USER unset) — could not send "${subject}".`);
      return false;
    }
    const message = { from: this.from, to, subject, text, ...(html ? { html } : {}) };
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const info = await this.transporter.sendMail(message);
        // Ethereal (a fake SMTP catcher for local testing) hands back a
        // preview link; a real provider returns false here.
        const previewUrl = nodemailer.getTestMessageUrl(info);
        if (previewUrl) this.logger.log(`Mail preview ("${subject}"): ${previewUrl}`);
        if (this.state.verified !== true) {
          this.state = { verified: true, checkedAt: new Date().toISOString(), lastError: null };
        }
        return true;
      } catch (err) {
        const detail = this.describe(err);
        if (attempt === 1 && this.isTemporary(err)) {
          this.logger.warn(`Mail "${subject}" failed (${detail}) — retrying once.`);
          await new Promise((r) => setTimeout(r, 2_000));
          continue;
        }
        this.state = { verified: false, checkedAt: new Date().toISOString(), lastError: detail };
        this.logger.error(`Failed to send mail "${subject}": ${detail}`);
        return false;
      }
    }
    return false;
  }

  private isTemporary(err: any): boolean {
    const code = err?.responseCode;
    if (typeof code === 'number') return code >= 400 && code < 500;
    return ['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'ECONNRESET'].includes(err?.code);
  }

  /** A short, human reason — the provider's reply without the stack trace. */
  private describe(err: any): string {
    if (err?.code === 'EAUTH') return `sign-in rejected by the mail server (${err.response ?? err.message})`;
    if (err?.code === 'ETIMEDOUT' || err?.code === 'ECONNECTION') return `cannot reach the mail server (${err.message})`;
    return String(err?.response ?? err?.message ?? err).slice(0, 300);
  }
}
