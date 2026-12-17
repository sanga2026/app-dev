import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, LessThanOrEqual, Repository } from 'typeorm';
import { MailService } from '../mail/mail.service';
import { SmsWhatsappService } from '../sms-whatsapp/sms-whatsapp.service';
import { OutboundChannel, OutboundMessageEntity } from './entities/outbound-message.entity';

/**
 * Email/SMS/WhatsApp that could not be sent when due — usually no internet
 * at an on-premise branch, or the provider was down. Each one is tried
 * again, less often as time passes, until it goes through or is too old to
 * still be useful (2 days in the cloud, 14 days on an on-premise server,
 * where a line can be down for days). See docs/on-premise.md.
 */
@Injectable()
export class OutboundQueueService {
  private readonly logger = new Logger(OutboundQueueService.name);
  private running = false;

  constructor(
    @InjectRepository(OutboundMessageEntity) private readonly repo: Repository<OutboundMessageEntity>,
    private readonly mail: MailService,
    private readonly sms: SmsWhatsappService,
    private readonly dataSource: DataSource,
  ) {}

  /** Marks the Messages page's log row once a kept message is finally sent
   * (or given up). Never throws. */
  private async markLog(id: string | null, status: 'SENT' | 'FAILED', reason: string | null) {
    if (!id) return;
    await this.dataSource
      .query(`UPDATE "message_log" SET "status" = $2, "reason" = $3, "sentAt" = CASE WHEN $2 = 'SENT' THEN now() ELSE "sentAt" END WHERE "id" = $1`, [id, status, reason])
      .catch(() => undefined);
  }

  private maxAgeMs(): number {
    const onPrem = (process.env.DEPLOYMENT_MODE ?? '').toLowerCase() === 'on-premise';
    return (onPrem ? 14 : 2) * 86_400_000;
  }

  /** Keep a message that failed now, to send again later. Never throws. */
  async keep(m: {
    channel: OutboundChannel; recipient: string; subject?: string | null; text: string; html?: string | null;
    template?: unknown; operation: string; bankId?: string | null; userId?: string | null; error?: string | null;
    messageLogId?: string | null;
  }): Promise<void> {
    try {
      await this.repo.insert({
        channel: m.channel, recipient: m.recipient.slice(0, 200), subject: m.subject?.slice(0, 300) ?? null,
        text: m.text, html: m.html ?? null, template: (m.template as any) ?? null, operation: m.operation.slice(0, 100),
        bankId: m.bankId ?? null, userId: m.userId ?? null, status: 'PENDING', attempts: 1,
        nextAttemptAt: new Date(Date.now() + 5 * 60_000), lastError: m.error?.slice(0, 500) ?? 'not delivered',
        messageLogId: m.messageLogId ?? null,
      });
    } catch (e: any) {
      this.logger.warn(`Could not keep an undelivered ${m.channel} for later: ${e?.message ?? e}`);
    }
  }

  /** Every 10 minutes: send what is due. */
  @Cron('*/10 * * * *')
  async retryDue(): Promise<{ sent: number; failed: number; gaveUp: number }> {
    const tally = { sent: 0, failed: 0, gaveUp: 0 };
    if (this.running) return tally;
    this.running = true;
    try {
      const due = await this.repo.find({
        where: { status: 'PENDING', nextAttemptAt: LessThanOrEqual(new Date()) },
        order: { nextAttemptAt: 'ASC' },
        take: 50,
      });
      for (const m of due) {
        if (Date.now() - m.createdAt.getTime() > this.maxAgeMs()) {
          m.status = 'GAVE_UP';
          tally.gaveUp++;
          await this.repo.save(m);
          await this.markLog(m.messageLogId, 'FAILED', 'Could not be delivered in time; no longer tried.');
          continue;
        }
        let ok = false;
        try {
          ok =
            m.channel === 'EMAIL' ? await this.mail.send(m.recipient, m.subject ?? '', m.text, m.html ?? undefined)
            : m.channel === 'SMS' ? await this.sms.sendSms(m.recipient, m.text, m.template ?? undefined)
            : await this.sms.sendWhatsapp(m.recipient, m.text, m.template ?? undefined);
        } catch (e: any) {
          m.lastError = String(e?.message ?? e).slice(0, 500);
        }
        m.attempts++;
        if (ok) {
          m.status = 'SENT';
          m.sentAt = new Date();
          tally.sent++;
          await this.markLog(m.messageLogId, 'SENT', null);
        } else {
          // 5, 10, 20, 40 minutes … then every hour.
          const waitMin = Math.min(60, 5 * 2 ** Math.min(m.attempts - 1, 4));
          m.nextAttemptAt = new Date(Date.now() + waitMin * 60_000);
          tally.failed++;
        }
        await this.repo.save(m);
        // The line is still down: no point trying the rest right now.
        if (!ok && tally.sent === 0 && tally.failed >= 3) break;
      }
      if (tally.sent || tally.gaveUp) {
        this.logger.log(`[OUTBOX] sent ${tally.sent} waiting message(s); ${tally.failed} still waiting; ${tally.gaveUp} too old.`);
      }
    } finally {
      this.running = false;
    }
    return tally;
  }

  async counts(): Promise<Record<string, number>> {
    const rows: { status: string; n: number }[] = await this.repo
      .createQueryBuilder('m').select('m.status', 'status').addSelect('count(*)::int', 'n').groupBy('m.status').getRawMany();
    return Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
  }
}
