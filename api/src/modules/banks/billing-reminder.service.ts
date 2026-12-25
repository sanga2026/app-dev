import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { alertDate, alertMoney } from '../notifications/alert-values';
import { CodedBadRequestException } from '../../common/utils/coded-exception.util';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { runAsPlatform } from '../../common/tenant/run-as-platform.util';
import { randomUUID } from 'crypto';

import {
  BankSubscriptionEntity,
  ReminderStage,
} from './entities/bank-subscription.entity';
import {
  BillingReminderRunEntity,
  BillingReminderRunDetailItem,
} from './entities/billing-reminder-run.entity';
import { BankEntity } from './entities/bank.entity';
import { BankSubscriptionService } from './bank-subscription.service';
import { SubscriptionBillingService, localDay } from './subscription-billing.service';
import { BranchSubscriptionEntity } from '../branches/entities/branch-subscription.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { UserEntity } from '../users/entities/user.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { GlobalSettingsService } from '../global-settings/global-settings.service';
import { SettingType } from '../global-settings/dto/global-setting.dto';
import {
  JobFrequency,
  buildCronExpression,
  assertValidFrequency,
} from '../../common/utils/cron-frequency.util';
import { getErrorMessage } from '../../common/utils/error-handler.util';
import { SystemLoggingService } from '../system-logs/system-logging.service';
import { Propagation, runInTransaction } from 'typeorm-transactional';
import { NoticeDeliveryService, OutboundNotice } from '../../common/messaging/notice-delivery.service';
import { AfterCommit } from '../../common/tenant/after-commit';
import { payByDate } from './pay-by.util';
import { MessageCenterService, MessageRequest, msgDate, msgMoney } from '../message-templates/message-center.service';

// Fallback until a Platform Owner configures BILLING_REMINDER_LEAD_DAYS in
// Platform Settings — matches this service's original hardcoded behavior,
// so shipping the setting doesn't change anything for a platform that
// never touches it.
const DEFAULT_BILLING_REMINDER_LEAD_DAYS = 7;

// Standard "dun before you cut off" grace window — reminders fire daily
// from day 1 overdue regardless; this only delays the automatic
// consequence (suspension) so a same-day payment-processing lag never
// triggers it.
const DEFAULT_BILLING_GRACE_PERIOD_DAYS = 0;

// Stored as one JSON value (not separate keys) so hour/minute/isPaused/
// frequency always read/write atomically together — mirrors
// InterestCreditingService's SCHEDULE_SETTING_KEY convention exactly.
const SCHEDULE_SETTING_KEY = 'BILLING_REMINDER_SCHEDULE';
const PLATFORM_CRON_NAME = 'billing-reminder-platform';

export interface BillingReminderScheduleState {
  hour: number;
  minute: number;
  isPaused: boolean;
  frequency: JobFrequency;
}

export interface BillingReminderRunResult {
  subscriptionsChecked: number;
  remindersSent: number;
  // `id` is a human-readable bank/branch name, never the raw database UUID —
  // the System Jobs admin page shows this directly to a viewer with no way
  // to look up what a UUID means.
  errors: { id: string; message: string }[];
}

export interface BillingReminderRunFilters {
  limit?: number;
  offset?: number;
  bankId?: string;
  dateFrom?: string;
  dateTo?: string;
}

/**
 * DUE-DATE PAYMENT REMINDERS
 *
 * This app has no invoicing or payment-collection system — there is no
 * "mark this subscription as paid" step anywhere. What this service does
 * is narrower and honest about that: on a schedule, it nudges each bank's
 * own Bank Admins and Branch Managers as `nextBillingDate` approaches, then
 * rolls the date forward once the DUE_TODAY reminder fires. That's a
 * recurring reminder cadence, not accounts-receivable bookkeeping — if a
 * real payment gateway/invoicing flow is ever built, this is the piece
 * that would need replacing with a genuine "was this paid" check.
 *
 * Runs on the same `SchedulerRegistry`/dynamic-`CronJob` infrastructure as
 * `InterestCreditingService`/`DepositRenewalService` (see those services'
 * class comments), platform-tier only — there is no bank-tier schedule here
 * the way those two jobs have one, because this job is inherently a single
 * platform-wide sweep across every bank's subscription in one pass; a
 * "bank's own schedule" wouldn't mean anything different from the platform
 * one. Unlike those two jobs (genuinely new, opt-in-only features), this
 * job already ran unconditionally before this scheduling infrastructure
 * existed (a plain hourly `setInterval` in `BanksModule`) — so
 * `onModuleInit()` self-seeds an hourly default schedule the first time it
 * finds none configured, instead of defaulting to "not scheduled," so a
 * platform that never touches the new Schedule UI keeps exactly its old
 * behavior.
 *
 * DRAFT banks (never deployed — see BankDeploymentStatus) are skipped:
 * they have no real banking activity yet, so a billing reminder for one
 * would be premature.
 */
import { TenantLifecycleService } from '../tenant-lifecycle/tenant-lifecycle.service';

@Injectable()
export class BillingReminderService implements OnModuleInit {
  private readonly logger = new Logger(BillingReminderService.name);

  constructor(
    @InjectRepository(BankSubscriptionEntity)
    private readonly subscriptionRepo: Repository<BankSubscriptionEntity>,
    @InjectRepository(BranchSubscriptionEntity)
    private readonly branchSubscriptionRepo: Repository<BranchSubscriptionEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(BillingReminderRunEntity)
    private readonly runRepo: Repository<BillingReminderRunEntity>,
    @InjectRepository(BankEntity)
    private readonly bankRepo: Repository<BankEntity>,
    @InjectRepository(BranchEntity)
    private readonly branchRepo: Repository<BranchEntity>,
    private readonly notificationsService: NotificationsService,
    private readonly bankSubscriptionService: BankSubscriptionService,
    private readonly billing: SubscriptionBillingService,
    private readonly globalSettings: GlobalSettingsService,
    private readonly schedulerRegistry: SchedulerRegistry,
    private readonly dataSource: DataSource,
    private readonly systemLogging: SystemLoggingService,
    private readonly noticeDelivery: NoticeDeliveryService,
    private readonly lifecycle: TenantLifecycleService,
    private readonly messageCenter: MessageCenterService,
  ) {}

  async onModuleInit() {
    // On a bank's own server a signed licence file replaces online billing
    // (docs/on-premise.md): no payment reminders, no automatic suspension.
    if ((process.env.DEPLOYMENT_MODE ?? '').trim().toLowerCase() === 'on-premise') {
      this.logger.log('[BILLING_REMINDER] on-premise installation: billing reminders and automatic suspension are off (licence file instead).');
      return;
    }
    const platform = await this.getPlatformSchedule();
    if (!platform) {
      // System-seeded (adminId null), not a real admin action — preserves
      // this job's pre-existing always-on hourly behavior for any platform
      // upgrading into this migration without anyone visiting the new
      // Schedule UI first. setPlatformSchedule() already registers the
      // cron as a side effect, so there's nothing further to do here.
      await this.setPlatformSchedule(0, 0, null, { frequency: 'HOURLY' });
      return;
    }
    if (!platform.isPaused) {
      this.registerCron(
        PLATFORM_CRON_NAME,
        platform.frequency,
        platform.hour,
        platform.minute,
        () => {
          this.executeCron().catch((e: unknown) =>
            this.logger.error(
              `[BILLING_REMINDER_CRON_FAILED] ${getErrorMessage(e)}`,
            ),
          );
        },
      );
    }
  }

  private async executeCron() {
    const result = await this.run('CRON');
    this.logger.log(
      `[BILLING_REMINDER] checked ${result.subscriptionsChecked} subscription(s), ` +
        `sent ${result.remindersSent} reminder(s), errors: ${result.errors.length}`,
    );
  }

  private validateTime(hour: number, minute: number) {
    if (!Number.isInteger(hour) || hour < 0 || hour > 23)
      throw new CodedBadRequestException('BILLING.HOUR_INVALID', 'hour must be 0-23.');
    if (!Number.isInteger(minute) || minute < 0 || minute > 59)
      throw new CodedBadRequestException('BILLING.MINUTE_INVALID', 'minute must be 0-59.');
  }

  // ───────────────── Platform-tier schedule (Platform Owner only — no bank tier) ─────────────────

  async getPlatformSchedule(): Promise<BillingReminderScheduleState | null> {
    const settings = await this.globalSettings.getAllSettings();
    const raw = settings[SCHEDULE_SETTING_KEY];
    if (!raw || typeof raw !== 'object') return null;
    const { hour, minute, isPaused, frequency } = raw;
    if (
      !Number.isInteger(hour) ||
      hour < 0 ||
      hour > 23 ||
      !Number.isInteger(minute) ||
      minute < 0 ||
      minute > 59
    )
      return null;
    const resolvedFrequency: JobFrequency = frequency ?? 'HOURLY';
    assertValidFrequency(resolvedFrequency);
    return { hour, minute, isPaused: !!isPaused, frequency: resolvedFrequency };
  }

  /** `adminId: null` is reserved for the one-time system self-seed in
   * `onModuleInit()` — every real HTTP-driven call always passes a real
   * admin id. */
  async setPlatformSchedule(
    hour: number,
    minute: number,
    adminId: string | null,
    params?: { frequency?: JobFrequency },
  ): Promise<BillingReminderScheduleState> {
    this.validateTime(hour, minute);
    const frequency: JobFrequency = params?.frequency ?? 'HOURLY';
    assertValidFrequency(frequency);
    const value = JSON.stringify({ hour, minute, isPaused: false, frequency });
    const existing = await this.globalSettings.getAllSettings();
    if (existing[SCHEDULE_SETTING_KEY] !== undefined) {
      await this.globalSettings.updateSetting(
        SCHEDULE_SETTING_KEY,
        { value, type: SettingType.JSON },
        adminId,
      );
    } else {
      await this.globalSettings.createSetting(
        {
          key: SCHEDULE_SETTING_KEY,
          value,
          type: SettingType.JSON,
          description: 'Platform-wide billing-reminder sweep schedule.',
        },
        adminId,
      );
    }
    this.registerCron(PLATFORM_CRON_NAME, frequency, hour, minute, () => {
      this.executeCron().catch((e: unknown) =>
        this.logger.error(
          `[BILLING_REMINDER_CRON_FAILED] ${getErrorMessage(e)}`,
        ),
      );
    });
    this.logger.log(
      `[BILLING_REMINDER] platform schedule set to ${hour}:${minute} (${frequency}) by ${adminId ?? 'system'}`,
    );
    return { hour, minute, isPaused: false, frequency };
  }

  async setPlatformPaused(
    isPaused: boolean,
    adminId: string,
  ): Promise<BillingReminderScheduleState> {
    const current = await this.getPlatformSchedule();
    if (!current)
      throw new CodedBadRequestException(
        'BILLING.NO_SCHEDULE_TO_PAUSE',
        'No schedule exists to pause/resume — schedule one first.',
      );
    const value = JSON.stringify({ ...current, isPaused });
    await this.globalSettings.updateSetting(
      SCHEDULE_SETTING_KEY,
      { value, type: SettingType.JSON },
      adminId,
    );
    if (isPaused) this.unregisterCron(PLATFORM_CRON_NAME);
    else
      this.registerCron(
        PLATFORM_CRON_NAME,
        current.frequency,
        current.hour,
        current.minute,
        () => {
          this.executeCron().catch((e: unknown) =>
            this.logger.error(
              `[BILLING_REMINDER_CRON_FAILED] ${getErrorMessage(e)}`,
            ),
          );
        },
      );
    this.logger.log(
      `[BILLING_REMINDER] platform schedule ${isPaused ? 'paused' : 'resumed'} by ${adminId}`,
    );
    return { ...current, isPaused };
  }

  async cancelPlatformSchedule(adminId: string): Promise<void> {
    await this.globalSettings.deleteSetting(SCHEDULE_SETTING_KEY);
    this.unregisterCron(PLATFORM_CRON_NAME);
    this.logger.log(`[BILLING_REMINDER] platform schedule cancelled by ${adminId}`);
  }

  // ───────────────── Cron registry plumbing ─────────────────

  private registerCron(
    name: string,
    frequency: JobFrequency,
    hour: number,
    minute: number,
    handler: () => void,
  ) {
    this.unregisterCron(name);
    const cronExpression = buildCronExpression(frequency, hour, minute);
    const job = new CronJob(cronExpression, handler);
    this.schedulerRegistry.addCronJob(name, job as any);
    job.start();
  }

  private unregisterCron(name: string) {
    if (this.schedulerRegistry.doesExist('cron', name)) {
      this.schedulerRegistry.deleteCronJob(name);
    }
  }

  /** How many days before `nextBillingDate` the first ("T_MINUS_7" —
   * a legacy internal name, not a literal 7-day guarantee) reminder
   * fires — Platform-Owner-configurable via Platform Settings
   * (BILLING_REMINDER_LEAD_DAYS), falling back to the original hardcoded
   * 7. T-1/due-today/overdue stay fixed regardless, since those are
   * meaningful checkpoints no matter how far out the first nudge starts. */
  private async resolveLeadDays(): Promise<number> {
    const settings = await this.globalSettings.getAllSettings();
    const value = Number(settings['BILLING_REMINDER_LEAD_DAYS']);
    return Number.isFinite(value) && value >= 2
      ? Math.floor(value)
      : DEFAULT_BILLING_REMINDER_LEAD_DAYS;
  }

  /** How many days past `nextBillingDate` an unpaid subscription is allowed
   * to sit before auto-suspension fires — Platform-Owner-configurable via
   * Platform Settings (BILLING_GRACE_PERIOD_DAYS), same pattern as
   * resolveLeadDays() above. OVERDUE reminders keep firing daily from day 1
   * regardless (unchanged) — this only gates the automatic CONSEQUENCE,
   * giving a same-day/short processing lag room before anything is
   * suspended, the standard "dun before you cut off" practice. */
  private async resolveGracePeriodDays(): Promise<number> {
    const settings = await this.globalSettings.getAllSettings();
    const value = Number(settings['BILLING_GRACE_PERIOD_DAYS']);
    return Number.isFinite(value) && value >= 0
      ? Math.floor(value)
      : DEFAULT_BILLING_GRACE_PERIOD_DAYS;
  }

  private determineStage(
    nextBillingDate: Date,
    now: Date,
    leadDays: number,
  ): ReminderStage | null {
    const daysUntilDue = this.calendarDayDiff(nextBillingDate, now);
    if (daysUntilDue < 0) return 'OVERDUE';
    if (daysUntilDue === 0) return 'DUE_TODAY';
    if (daysUntilDue === 1) return 'T_MINUS_1';
    if (daysUntilDue === leadDays) return 'T_MINUS_7';
    return null;
  }

  /** Whole calendar days between two dates, ignoring time-of-day — so a
   * due date of "today at 00:00" and "now" at any hour both read as 0. */
  private calendarDayDiff(target: Date, from: Date): number {
    const t = new Date(
      target.getFullYear(),
      target.getMonth(),
      target.getDate(),
    );
    const f = new Date(from.getFullYear(), from.getMonth(), from.getDate());
    return Math.round((t.getTime() - f.getTime()) / (24 * 60 * 60 * 1000));
  }

  private isSameCalendarDay(a: Date, b: Date): boolean {
    return this.calendarDayDiff(a, b) === 0;
  }

  /** Suspends a bank once its subscription has been OVERDUE for longer than
   * the configured grace period — see BankEntity.suspendedForNonPaymentAt's
   * own doc comment for exactly what this does/doesn't undo later.
   * Idempotent by construction (only ever called while sub.bank.isActive is
   * still true), so a second call on an already-suspended bank is
   * impossible from this service's own call site, but the write itself is
   * still safe to repeat. */
  private async suspendBankForNonPayment(bank: BankEntity, now: Date, outbox: OutboundNotice[]): Promise<void> {
    if ((process.env.DEPLOYMENT_MODE ?? '').trim().toLowerCase() === 'on-premise') return; // licence file instead
    const owedBank = await this.billing.outstanding(bank.id, null);
    bank.isActive = false;
    bank.suspendedForNonPaymentAt = now;
    await this.bankRepo.save(bank);
    await this.lifecycle.record({
      bankId: bank.id, action: 'SUSPENDED', reasonCode: 'NON_PAYMENT',
      note: 'Suspended automatically: payment overdue beyond the grace period.', actor: null,
      details: { automatic: true, owed: owedBank },
    });

    this.systemLoggingWarn(
      `Bank '${bank.name}' automatically suspended — its subscription payment is overdue beyond the configured grace period.`,
      bank.id,
      null,
    );

    const managers = await this.userRepo
      .createQueryBuilder('user')
      .where('user.bankId = :bankId', { bankId: bank.id })
      .andWhere('user.isActive = true')
      .andWhere('user.branchId IS NULL')
      .getMany();
    const title = 'Bank suspended — payment overdue';
    const message = `'${bank.name}' has been automatically suspended because its subscription payment is overdue.${owedBank > 0 ? ` Amount outstanding: ${this.rupees(owedBank)}.` : ''} Contact the platform team to arrange payment and reactivate.`;
    const link = `/banks/${bank.id}?tab=subscription`;
    for (const manager of managers) {
      await this.notificationsService.notify(manager.id, {
        type: 'BILLING_REMINDER', title, message, link,
        alert: 'INAPP_SERVICE_SUSPENDED', values: { 'alert.name': bank.name, 'alert.amount': alertMoney(owedBank) },
      });
    }
    this.queueNotices(outbox, managers, title, message, link, [bank.name, 'suspended', this.rupees(owedBank, true), now.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })],
      { event: 'SERVICE_SUSPENDED', values: { 'bill.for': bank.name, 'bill.amount': msgMoney(owedBank), 'bill.dueDate': msgDate(now) } });
    this.logger.warn(`[BANK_SUSPENDED_NONPAYMENT]: bank ${bank.id} (${bank.name}) auto-suspended.`);
  }

  /** Same for a branch's own subscription (BranchBillingMode
   * .BANK_AND_BRANCH only). */
  /** Reminders and the automatic stop for a live branch whose onboarding
   * deposit is unpaid. Returns how many people were reminded. */
  private async handleBranchDeposit(
    sub: BranchSubscriptionEntity, now: Date, leadDays: number, graceDays: number, outbox: OutboundNotice[],
  ): Promise<number> {
    const fee = sub.onboardingFee == null ? 0 : Number(sub.onboardingFee);
    if (!(fee > 0) || sub.initialDepositCollectedAt || !sub.branch) return 0;
    // Only a branch already running owes it this way; a new branch cannot
    // start before paying (the deploy checklist).
    if (!sub.branch.isActive && !sub.branch.suspendedForNonPaymentAt) return 0;
    const [paid] = await this.dataSource.query(
      `SELECT COALESCE(SUM(amount), 0)::float AS s FROM subscription_payments
        WHERE "branchId" = $1 AND "paymentType" = 'INITIAL_DEPOSIT' AND deleted_at IS NULL`, [sub.branchId]);
    const owed = Math.round(Math.max(0, fee - Number(paid?.s ?? 0)) * 100) / 100;
    if (owed <= 0.004) return 0;

    if (!sub.depositDueDate) {
      const d = localDay(new Date(sub.nextBillingDate));
      sub.depositDueDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      await this.branchSubscriptionRepo.update(sub.id, { depositDueDate: sub.depositDueDate });
    }
    const due = localDay(sub.depositDueDate);
    const stage = this.determineStage(due, now, leadDays);
    if (!stage) return 0;

    if (stage === 'OVERDUE' && sub.branch.isActive && -this.calendarDayDiff(due, now) >= graceDays) {
      await this.suspendBranchForNonPayment(sub.branch, sub.bankId, now, outbox, owed);
    }
    const sentToday = sub.depositReminderSentAt && this.isSameCalendarDay(sub.depositReminderSentAt, now);
    if (stage !== 'OVERDUE' && sub.depositReminderStage === stage) return 0;
    if (stage === 'OVERDUE' && sentToday) return 0;

    const managers = await this.userRepo
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.role', 'role')
      .where('user.isActive = true')
      .andWhere(
        `((user.branchId = :branchId OR (user.bankId = :bankId AND user.branchId IS NULL))
          AND (role.permissions->'billing'->>'read') = 'true')`,
        { branchId: sub.branchId, bankId: sub.bankId },
      )
      .getMany();
    sub.depositReminderStage = stage;
    sub.depositReminderSentAt = now;
    await this.branchSubscriptionRepo.update(sub.id, { depositReminderStage: stage, depositReminderSentAt: now });
    if (managers.length === 0) return 0;

    const name = sub.branch.name;
    const dueText = due.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    const amount = this.rupees(owed);
    const title = stage === 'OVERDUE' ? 'Branch onboarding deposit overdue' : 'Branch onboarding deposit due';
    const message = stage === 'OVERDUE'
      ? `${name}'s onboarding deposit of ${amount} was due on ${dueText} and is not paid. The branch stops ${graceDays > 0 ? `${graceDays} day(s) after the due date` : 'once the due date has passed'} until it is paid.`
      : `${name}'s onboarding deposit of ${amount} is not paid yet. Please pay it by ${dueText}; after that the branch stops until it is paid.`;
    const link = `/banks/${sub.bankId}/branches/${sub.branchId}?tab=subscription`;
    for (const m of managers) {
      await this.notificationsService.notify(m.id, {
        type: 'BILLING_REMINDER', title, message, link,
        alert: 'INAPP_DEPOSIT_REMINDER', values: { 'alert.name': name, 'alert.date': alertDate(due), 'alert.amount': alertMoney(owed) },
      });
    }
    this.queueNotices(outbox, managers, title, message, link,
      this.smsVars(stage, name, owed, due),
      this.billMessage(stage, name, 'onboarding deposit', owed, due, leadDays), sub.branchId);
    return managers.length;
  }

  private async suspendBranchForNonPayment(
    branch: BranchEntity, bankId: string, now: Date, outbox: OutboundNotice[],
    depositOwed = 0,
  ): Promise<void> {
    if ((process.env.DEPLOYMENT_MODE ?? '').trim().toLowerCase() === 'on-premise') return; // licence file instead
    const forDeposit = depositOwed > 0;
    const owedBranch = Math.round(((await this.billing.outstanding(bankId, branch.id)) + depositOwed) * 100) / 100;
    branch.isActive = false;
    branch.suspendedForNonPaymentAt = now;
    await this.branchRepo.save(branch);
    await this.lifecycle.record({
      bankId, branchId: branch.id, action: 'BRANCH_SUSPENDED', reasonCode: 'NON_PAYMENT',
      note: forDeposit
        ? 'Suspended automatically: onboarding deposit unpaid beyond its pay-by date and the grace period.'
        : 'Suspended automatically: payment overdue beyond the grace period.', actor: null,
      details: { automatic: true, owed: owedBranch, ...(forDeposit ? { depositOwed } : {}) },
    });

    this.systemLoggingWarn(
      `Branch '${branch.name}' automatically suspended — its subscription payment is overdue beyond the configured grace period.`,
      bankId,
      branch.id,
    );

    const managers = await this.userRepo
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.role', 'role')
      .where('user.isActive = true')
      .andWhere(
        `(
          (user.branchId = :branchId OR (user.bankId = :bankId AND user.branchId IS NULL))
          AND (role.permissions->'billing'->>'read') = 'true'
        )`,
        { branchId: branch.id, bankId },
      )
      .getMany();
    const title = forDeposit ? 'Branch stopped — onboarding deposit unpaid' : 'Branch suspended — payment overdue';
    const message = `'${branch.name}' has been automatically suspended because its ${forDeposit ? 'onboarding deposit' : 'subscription payment'} is overdue.${owedBranch > 0 ? ` Amount outstanding: ${this.rupees(owedBranch)}.` : ''} Contact the platform team to arrange payment and reactivate.`;
    const link = `/banks/${bankId}/branches/${branch.id}?tab=subscription`;
    for (const manager of managers) {
      await this.notificationsService.notify(manager.id, {
        type: 'BILLING_REMINDER', title, message, link,
        alert: forDeposit ? 'INAPP_DEPOSIT_SUSPENDED' : 'INAPP_SERVICE_SUSPENDED', values: { 'alert.name': branch.name, 'alert.amount': alertMoney(owedBranch) },
      });
    }
    this.queueNotices(outbox, managers, title, message, link, [branch.name, 'suspended', this.rupees(owedBranch, true), now.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })],
      { event: 'SERVICE_SUSPENDED', values: { 'bill.for': branch.name, 'bill.amount': msgMoney(owedBranch), 'bill.dueDate': msgDate(now) } }, branch.id);
    this.logger.warn(`[BRANCH_SUSPENDED_NONPAYMENT]: branch ${branch.id} (${branch.name}) auto-suspended.`);
  }

  private systemLoggingWarn(message: string, bankId: string | null, branchId: string | null) {
    this.systemLogging.logError({
      message,
      severity: 'WARNING',
      category: 'BUSINESS_LOGIC',
      operation: 'BillingReminderService.suspendForNonPayment',
      bankId,
      branchId,
    }).catch(() => undefined);
  }

  /** Notifies this subscription's bank's managers, returning how many
   * actually got notified (0 = no active Bank Admin/Branch Manager to
   * notify — logged, not an error). */
  private async notifyManagers(
    sub: BankSubscriptionEntity,
    stage: ReminderStage,
    leadDays: number,
    outbox: OutboundNotice[],
  ): Promise<number> {
    // Everyone at this bank whose role may see its bill (billing.read) —
    // decided by permission, never by a role's name.
    const managers = await this.userRepo
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.role', 'role')
      .where('user.bankId = :bankId', { bankId: sub.bankId })
      .andWhere('user.isActive = true')
      .andWhere(
        `(role.permissions->'billing'->>'read') = 'true'`,
      )
      .getMany();
    if (managers.length === 0) {
      this.logger.warn(
        `[BILLING_REMINDER] bank ${sub.bankId} has no active Bank Admin/Branch Manager to notify (stage ${stage}).`,
      );
      return 0;
    }

    const { title, message: base } = this.composeMessage(sub, stage, leadDays);
    // Before the period's bill is raised (the "coming up" reminders) nothing
    // is outstanding yet, so the reminder quotes the bill so far instead of ₹0.
    const unpaid = await this.billing.outstanding(sub.bankId, null);
    const owed = unpaid > 0 ? unpaid : await this.expectedBankBill(sub.bankId);
    const message = this.withAmount(base, unpaid, owed);
    const link = `/banks/${sub.bankId}?tab=subscription`;
    for (const manager of managers) {
      await this.notificationsService.notify(manager.id, {
        type: 'BILLING_REMINDER', title, message, link,
        alert: 'INAPP_BILL_REMINDER', values: { 'alert.name': sub.bank?.name ?? '', 'alert.date': alertDate(payByDate(sub)), 'alert.amount': alertMoney(owed) },
      });
    }
    this.queueNotices(outbox, managers, title, message, link,
      this.smsVars(stage, sub.bank?.name ?? 'Your bank', owed, payByDate(sub)),
      this.billMessage(stage, sub.bank?.name ?? 'Your bank', sub.plan?.name, owed, payByDate(sub), leadDays));
    return managers.length;
  }

  /** The bill so far for the bank's current period (plan fee, use above
   * the plan, messages), as the Billing tab's "Your bill" card shows it. */
  private async expectedBankBill(bankId: string): Promise<number> {
    try {
      return Number((await this.bankSubscriptionService.getPaymentStatus(bankId))?.data?.thisPeriodSoFar ?? 0);
    } catch (e) {
      this.logger.warn(`[BILLING_REMINDER] bill estimate failed for bank ${bankId}: ${getErrorMessage(e)}`);
      return 0;
    }
  }

  private withAmount(base: string, unpaid: number, expected: number): string {
    if (unpaid > 0) return `${base} Amount outstanding: ${this.rupees(unpaid)}.`;
    if (expected > 0) return `${base} Bill so far: ${this.rupees(expected)} (the final amount is worked out on the due date).`;
    return base;
  }

  /** ₹ for the app and email. SMS uses "Rs" instead (smsVars) — the ₹ sign
   * forces a text into Unicode, halving its length, and some phones show a box. */
  private rupees(amount: number, forSms = false): string {
    return `${forSms ? 'Rs ' : '₹'}${Number(amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  /** SMS/WhatsApp only when action is needed now (due today, overdue,
   * suspended) — the earlier "coming up" reminders go by email and in-app
   * only. Variables of the BILLING template, in order: bank or branch name,
   * status (due today / overdue / suspended), amount outstanding, date. */
  private smsVars(stage: ReminderStage, name: string, owed: number, due: Date): string[] | null {
    if (stage !== 'DUE_TODAY' && stage !== 'OVERDUE') return null;
    const dueText = new Date(due).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    return [name, stage === 'DUE_TODAY' ? 'due today' : 'overdue', this.rupees(owed, true), dueText];
  }

  /** Email (and, when smsVars is given, SMS/WhatsApp) copies of an in-app
   * billing notice. Only queued here — run() sends them after its database
   * work, outside any transaction. */
  private queueNotices(
    outbox: OutboundNotice[],
    recipients: UserEntity[],
    subject: string,
    text: string,
    link: string,
    smsVars: string[] | null,
    message?: { event: string; values: Record<string, unknown> },
    /** The branch the bill belongs to, so the delivery log shows it. */
    branchId: string | null = null,
  ) {
    for (const u of recipients) {
      outbox.push({
        userId: u.id,
        bankId: u.bankId ?? null,
        branchId,
        email: u.email ?? null,
        phone: u.phoneNumber ?? null,
        subject,
        text,
        link,
        ...(smsVars ? { sms: { purpose: 'BILLING' as const, vars: smsVars.map((v) => v.slice(0, 30)) } } : {}),
        // SMS/WhatsApp only when action is needed now (see smsVars).
        ...(message ? { message: { ...message, emailOnly: !smsVars } } : {}),
      });
    }
  }

  /** Message and values for a billing reminder stage. */
  private billMessage(stage: ReminderStage, forName: string, plan: string | undefined, owed: number, due: Date, leadDays: number) {
    const event = stage === 'DUE_TODAY' ? 'BILL_DUE_TODAY' : stage === 'OVERDUE' ? 'BILL_OVERDUE' : 'BILL_DUE_SOON';
    return {
      event,
      values: {
        'bill.for': forName, 'bill.plan': plan ?? '', 'bill.amount': msgMoney(owed), 'bill.dueDate': msgDate(due),
        'bill.daysLeft': String(stage === 'T_MINUS_1' ? 1 : leadDays),
      },
    };
  }

  private composeMessage(
    sub: BankSubscriptionEntity,
    stage: ReminderStage,
    leadDays: number,
  ): { title: string; message: string } {
    const bankName = sub.bank?.name ?? 'Your institution';
    const planName = sub.plan?.name ?? 'your plan';
    const dueDate = payByDate(sub).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

    switch (stage) {
      case 'T_MINUS_7':
        return {
          title: 'Upcoming subscription payment',
          message: `${bankName}'s ${planName} subscription payment is due in ${leadDays} days, on ${dueDate}. Please arrange payment with the platform team ahead of the due date.`,
        };
      case 'T_MINUS_1':
        return {
          title: 'Subscription payment due tomorrow',
          message: `${bankName}'s ${planName} subscription payment is due tomorrow (${dueDate}).`,
        };
      case 'DUE_TODAY':
        return {
          title: 'Subscription payment due today',
          message: `${bankName}'s ${planName} subscription payment is due today (${dueDate}). Please contact the platform team to complete payment.`,
        };
      case 'OVERDUE':
        return {
          title: 'Subscription payment overdue',
          message: `${bankName}'s ${planName} subscription payment was due on ${dueDate} and is now overdue. Please arrange payment as soon as possible.`,
        };
    }
  }

  /** Branch-level counterpart to notifyManagers() — recipients are the
   * people of this branch AND of head office whose role may see the bill
   * (billing.read) — "reminder for payment should be sent to both the
   * branch and the bank admin," not just one or the other. */
  private async notifyBranchAndBankManagers(
    sub: BranchSubscriptionEntity,
    stage: ReminderStage,
    leadDays: number,
    outbox: OutboundNotice[],
  ): Promise<number> {
    const managers = await this.userRepo
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.role', 'role')
      .where('user.isActive = true')
      .andWhere(
        `(
          (user.branchId = :branchId OR (user.bankId = :bankId AND user.branchId IS NULL))
          AND (role.permissions->'billing'->>'read') = 'true'
        )`,
        { branchId: sub.branchId, bankId: sub.bankId },
      )
      .getMany();
    if (managers.length === 0) {
      this.logger.warn(
        `[BILLING_REMINDER] branch ${sub.branchId} has no active branch/bank staff to notify (stage ${stage}).`,
      );
      return 0;
    }

    const { title, message: base } = this.composeBranchMessage(sub, stage, leadDays);
    const unpaid = await this.billing.outstanding(sub.bankId, sub.branchId);
    const owed = unpaid > 0 ? unpaid : this.billing.priceBranch(sub).total;
    const message = this.withAmount(base, unpaid, owed);
    const link = `/banks/${sub.bankId}/branches/${sub.branchId}?tab=subscription`;
    for (const manager of managers) {
      await this.notificationsService.notify(manager.id, {
        type: 'BILLING_REMINDER', title, message, link,
        alert: 'INAPP_BILL_REMINDER', values: { 'alert.name': sub.branch?.name ?? '', 'alert.date': alertDate(sub.nextBillingDate), 'alert.amount': alertMoney(owed) },
      });
    }
    this.queueNotices(outbox, managers, title, message, link,
      this.smsVars(stage, sub.branch?.name ?? 'Your branch', owed, sub.nextBillingDate),
      this.billMessage(stage, sub.branch?.name ?? 'Your branch', sub.plan?.name, owed, sub.nextBillingDate, leadDays), sub.branchId);
    return managers.length;
  }

  private composeBranchMessage(
    sub: BranchSubscriptionEntity,
    stage: ReminderStage,
    leadDays: number,
  ): { title: string; message: string } {
    const branchName = sub.branch?.name ?? 'This branch';
    const planName = sub.plan?.name ?? 'its plan';
    const dueDate = sub.nextBillingDate.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

    switch (stage) {
      case 'T_MINUS_7':
        return {
          title: 'Upcoming branch subscription payment',
          message: `${branchName}'s ${planName} subscription payment is due in ${leadDays} days, on ${dueDate}. Please arrange payment ahead of the due date.`,
        };
      case 'T_MINUS_1':
        return {
          title: 'Branch subscription payment due tomorrow',
          message: `${branchName}'s ${planName} subscription payment is due tomorrow (${dueDate}).`,
        };
      case 'DUE_TODAY':
        return {
          title: 'Branch subscription payment due today',
          message: `${branchName}'s ${planName} subscription payment is due today (${dueDate}).`,
        };
      case 'OVERDUE':
        return {
          title: 'Branch subscription payment overdue',
          message: `${branchName}'s ${planName} subscription payment was due on ${dueDate} and is now overdue. Please arrange payment as soon as possible.`,
        };
    }
  }

  /** Recent runs, most recent first, paginated and optionally filtered to a
   * bank — backs the System Jobs monitoring page. With no bank filter,
   * returns the platform-total row per run (not every bank's row),
   * matching InterestCreditingService.listRuns()'s exact convention. */
  async listRuns(
    filters: BillingReminderRunFilters = {},
  ): Promise<{ data: any[]; total: number }> {
    const qb = this.runRepo
      .createQueryBuilder('r')
      .leftJoin(BankEntity, 'bank', 'bank.id = r.bankId')
      .addSelect(['bank.id', 'bank.name']);

    if (filters.bankId) {
      qb.andWhere('r.bankId = :bankId', { bankId: filters.bankId });
    } else {
      qb.andWhere('r.bankId IS NULL');
    }
    if (filters.dateFrom)
      qb.andWhere('r.runAt >= :dateFrom', { dateFrom: filters.dateFrom });
    if (filters.dateTo)
      qb.andWhere('r.runAt <= :dateTo', { dateTo: filters.dateTo });

    qb.orderBy('r.runAt', 'DESC')
      .limit(filters.limit ?? 20)
      .offset(filters.offset ?? 0);

    const { entities, raw } = await qb.getRawAndEntities();
    const total = await qb.getCount();
    const data = entities.map((e, i) => ({
      ...e,
      bank: raw[i]?.bank_id ? { id: raw[i].bank_id, name: raw[i].bank_name } : null,
    }));
    return { data, total };
  }

  /** Single run's full detail — backs the System Jobs "view details"
   * drill-down. */
  async getRun(id: string): Promise<BillingReminderRunEntity | null> {
    return this.runRepo.findOne({ where: { id } });
  }

  /** Callable directly (manual trigger endpoint) as well as by the cron
   * handler above — a schedule tick is just one caller of this. Always
   * platform-wide (see this service's class comment for why there is no
   * bank-scoped variant). Persists a platform-total row PLUS one row per
   * bank that has a subscription, all sharing one runBatchId. */
  async run(
    triggeredBy: 'CRON' | 'MANUAL' = 'CRON',
    triggeredByUserId: string | null = null,
    /** Limit the sweep to one bank (its own subscription and its branches'),
     * for a platform "run for this bank" or a test. Null = every bank. */
    onlyBankId: string | null = null,
  ): Promise<BillingReminderRunResult> {
    try {
      // Tier B — an unscoped CRON-triggered read has no session variables
      // set at all, so without this it silently sees zero subscriptions
      // once RLS is enforced.
      const subscriptions = await runAsPlatform(this.dataSource, () =>
        this.subscriptionRepo.find({ where: onlyBankId ? { bankId: onlyBankId } : {}, relations: ['bank', 'plan'] }),
      );
      const now = new Date();
      const leadDays = await this.resolveLeadDays();
      const gracePeriodDays = await this.resolveGracePeriodDays();
      const runBatchId = randomUUID();
      const outbox: OutboundNotice[] = [];

      let subscriptionsChecked = 0;
      let remindersSent = 0;
      const platformErrors: { id: string; message: string }[] = [];
      const platformDetails: BillingReminderRunDetailItem[] = [];
      const byBank = new Map<
        string,
        { subscriptionsChecked: number; remindersSent: number }
      >();
      const bankErrors = new Map<string, { id: string; message: string }[]>();
      const bankDetails = new Map<string, BillingReminderRunDetailItem[]>();

      for (const sub of subscriptions) {
        subscriptionsChecked++;
        if (!byBank.has(sub.bankId))
          byBank.set(sub.bankId, { subscriptionsChecked: 0, remindersSent: 0 });
        byBank.get(sub.bankId)!.subscriptionsChecked++;

        try {
          if (!sub.bank || sub.bank.deploymentStatus !== 'ACTIVE') continue;

          // A plan switch planned for today (or earlier) applies first: the
          // old period is billed on the old plan, the next on the new one.
          if (sub.pendingTerms && sub.pendingFrom && now >= new Date(sub.pendingFrom)) {
            await runAsPlatform(this.dataSource,
              () => this.bankSubscriptionService.applyPendingSwitch(sub.bankId, now, sub), sub.bankId);
          }

          // A period that has ended gets its bill now — from the usage
          // actually logged in it — and any money already paid in advance
          // is applied, which may close the cycle before a reminder is due.
          if (now >= new Date(sub.nextBillingDate)) {
            await runAsPlatform(this.dataSource, () => this.billing.settle(
              { kind: 'BANK', sub }, now, null,
              undefined,
            ), sub.bankId);
          }

          // A bank-level plan that has ended moves every branch onto its own
          // plan (docs/plans.md). After that the bank is reminded only while
          // a bank bill is still unpaid.
          if (sub.endsAt && !sub.convertedAt && now >= new Date(sub.endsAt)) {
            await runAsPlatform(this.dataSource, () => this.bankSubscriptionService.moveToBranchPlansIfDue(sub, now), sub.bankId);
          }
          if (sub.endsAt && new Date(sub.nextBillingDate).getTime() > new Date(sub.endsAt).getTime()) continue;

          // Reminders, "overdue" and suspension count from the pay-by date:
          // the period end plus the bank's payment terms, or a later date
          // the platform granted. Billing itself stays at the period end.
          const payBy = payByDate(sub);
          const stage = this.determineStage(payBy, now, leadDays);
          if (!stage) continue;

          // 🛡️ Non-payment enforcement — independent of the reminder-dedup
          // logic below, so it still fires the day the grace threshold is
          // crossed even if a reminder already went out today. Guarded on
          // sub.bank.isActive so a bank already suspended (for this reason
          // or any other) is never redundantly re-saved/re-notified every
          // day OVERDUE keeps firing.
          if (stage === 'OVERDUE' && sub.bank.isActive) {
            const daysOverdue = -this.calendarDayDiff(payBy, now);
            if (daysOverdue >= gracePeriodDays) {
              await runAsPlatform(
                this.dataSource,
                () => this.suspendBankForNonPayment(sub.bank, now, outbox),
                sub.bankId,
              );
            }
          }

          // Every stage fires once — except OVERDUE, which keeps nudging
          // once per calendar day until it's resolved (a real payment, or —
          // absent one — the automatic suspension above, once past grace).
          const sentToday =
            sub.lastReminderSentAt &&
            this.isSameCalendarDay(sub.lastReminderSentAt, now);
          if (stage !== 'OVERDUE' && sub.lastReminderStage === stage) continue;
          if (stage === 'OVERDUE' && sentToday) continue;

          // notifyManagers() queries users (Tier C) — no ambient session
          // variables under a CRON trigger, so scope it explicitly.
          const recipientCount = await runAsPlatform(
            this.dataSource,
            () => this.notifyManagers(sub, stage, leadDays, outbox),
            sub.bankId,
          );
          if (recipientCount > 0) {
            remindersSent++;
            byBank.get(sub.bankId)!.remindersSent++;
            const item: BillingReminderRunDetailItem = {
              bankId: sub.bankId,
              bankName: sub.bank.name,
              stage,
              recipientCount,
            };
            platformDetails.push(item);
            if (!bankDetails.has(sub.bankId)) bankDetails.set(sub.bankId, []);
            bankDetails.get(sub.bankId)!.push(item);
          }

          sub.lastReminderStage = stage;
          sub.lastReminderSentAt = now;

          // 🛡️ nextBillingDate no longer auto-advances here on DUE_TODAY —
          // it only advances on a confirmed RECURRING payment now (see
          // BankSubscriptionService.recordPayment()). An unpaid DUE_TODAY
          // simply rolls into OVERDUE the next day exactly like any other
          // unpaid due date, instead of the reminder clock silently
          // resetting itself regardless of payment.

          // runAsPlatform scopes this write's RLS session variables to
          // sub.bankId — see its own doc comment (this cron job has no
          // HTTP request to inherit tenant context from otherwise).
          await runAsPlatform(this.dataSource, () => this.subscriptionRepo.save(sub), sub.bankId);
        } catch (error) {
          // One bank's failure (e.g. a transient notify() issue) must never
          // block the sweep from processing every other bank.
          const message = getErrorMessage(error);
          const label = sub.bank?.name ?? sub.bankId;
          platformErrors.push({ id: label, message });
          if (!bankErrors.has(sub.bankId)) bankErrors.set(sub.bankId, []);
          bankErrors.get(sub.bankId)!.push({ id: label, message });
          this.logger.error(`[BILLING_REMINDER_ERROR] bank ${sub.bankId}: ${message}`);
        }
      }

      // ── Branch subscriptions — same sweep, folded into the SAME per-bank
      // rows above (not a third Run-entity tier) rather than duplicated
      // machinery. Deliberately does NOT skip branches whose parent bank is
      // still DRAFT (unlike the bank loop's own skip above) — a bank's own
      // deploy checklist requires at least one ACTIVE branch to exist, and
      // a branch can only become active by paying its OWN deposit, so
      // gating branch reminders on the bank already being deployed would
      // create an unbreakable chicken-and-egg deadlock on every bank's
      // very first branch. See BranchesService.getDeployChecklist()'s own
      // comment for the same reasoning on the activation-gate side. ──
      // Tier B — same unscoped-read gap as the bank-level find() above.
      const branchSubscriptions = await runAsPlatform(this.dataSource, () =>
        this.branchSubscriptionRepo.find({
          where: onlyBankId ? { bankId: onlyBankId } : {},
          relations: ['branch', 'branch.bank', 'plan'],
        }),
      );
      for (const sub of branchSubscriptions) {
        subscriptionsChecked++;
        if (!byBank.has(sub.bankId))
          byBank.set(sub.bankId, { subscriptionsChecked: 0, remindersSent: 0 });
        byBank.get(sub.bankId)!.subscriptionsChecked++;

        try {
          if (!sub.branch) continue; // orphaned row (branch hard-deleted) — nothing to notify about

          // A plan change planned for today (or earlier) applies first: the
          // old period is billed on the old plan, the next on the new one.
          if (sub.pendingTerms && sub.pendingFrom && now >= new Date(sub.pendingFrom)) {
            await runAsPlatform(this.dataSource,
              () => this.billing.applyBranchPendingIfDue(sub, now), sub.bankId);
          }

          if (now >= new Date(sub.nextBillingDate)) {
            await runAsPlatform(this.dataSource, () => this.billing.settle(
              { kind: 'BRANCH', sub }, now, null,
              undefined,
            ), sub.bankId);
          }

          // An unpaid onboarding deposit on a live branch is treated like a
          // bill: pay-by date, reminders, and the same stop after the grace
          // days (docs/plans.md, "Unpaid deposit").
          const depositSent = await runAsPlatform(this.dataSource,
            () => this.handleBranchDeposit(sub, now, leadDays, gracePeriodDays, outbox), sub.bankId);
          if (depositSent > 0) { remindersSent++; byBank.get(sub.bankId)!.remindersSent++; }

          const stage = this.determineStage(sub.nextBillingDate, now, leadDays);
          if (!stage) continue;

          // 🛡️ Same non-payment enforcement as the bank loop above —
          // deliberately unaffected by the parent bank's own deployment
          // status (same anti-deadlock reasoning as the reminder logic
          // itself, see this block's own comment above).
          if (stage === 'OVERDUE' && sub.branch.isActive) {
            const daysOverdue = -this.calendarDayDiff(sub.nextBillingDate, now);
            if (daysOverdue >= gracePeriodDays) {
              await runAsPlatform(
                this.dataSource,
                () => this.suspendBranchForNonPayment(sub.branch, sub.bankId, now, outbox),
                sub.bankId,
              );
            }
          }

          const sentToday =
            sub.lastReminderSentAt &&
            this.isSameCalendarDay(sub.lastReminderSentAt, now);
          if (stage !== 'OVERDUE' && sub.lastReminderStage === stage) continue;
          if (stage === 'OVERDUE' && sentToday) continue;

          // notifyBranchAndBankManagers() queries users (Tier C) — no
          // ambient session variables under a CRON trigger.
          const recipientCount = await runAsPlatform(
            this.dataSource,
            () => this.notifyBranchAndBankManagers(sub, stage, leadDays, outbox),
            sub.bankId,
          );
          if (recipientCount > 0) {
            remindersSent++;
            byBank.get(sub.bankId)!.remindersSent++;
            const item: BillingReminderRunDetailItem = {
              bankId: sub.bankId,
              bankName: sub.branch.bank?.name ?? null,
              branchId: sub.branchId,
              branchName: sub.branch.name,
              stage,
              recipientCount,
            };
            platformDetails.push(item);
            if (!bankDetails.has(sub.bankId)) bankDetails.set(sub.bankId, []);
            bankDetails.get(sub.bankId)!.push(item);
          }

          sub.lastReminderStage = stage;
          sub.lastReminderSentAt = now;

          // 🛡️ Same "advance only on confirmed payment" fix as the bank
          // loop — see BranchSubscriptionService.recordPayment().

          await runAsPlatform(this.dataSource, () => this.branchSubscriptionRepo.save(sub), sub.bankId);
        } catch (error) {
          const message = getErrorMessage(error);
          const label = sub.branch?.name ?? sub.branchId;
          platformErrors.push({ id: label, message });
          if (!bankErrors.has(sub.bankId)) bankErrors.set(sub.bankId, []);
          bankErrors.get(sub.bankId)!.push({ id: label, message });
          this.logger.error(
            `[BILLING_REMINDER_ERROR] branch ${sub.branchId}: ${message}`,
          );
        }
      }

      const rows: Partial<BillingReminderRunEntity>[] = [
        {
          bankId: null,
          subscriptionsChecked,
          remindersSent,
          errors: platformErrors,
          details: platformDetails,
        },
        ...Array.from(byBank.entries()).map(([bankId, totals]) => ({
          bankId,
          subscriptionsChecked: totals.subscriptionsChecked,
          remindersSent: totals.remindersSent,
          errors: bankErrors.get(bankId) ?? [],
          details: bankDetails.get(bankId) ?? [],
        })),
      ];
      // Mixed bankId values in one bulk insert (a platform-wide summary row
      // plus one per bank) — platform_scope='on' alone satisfies Tier C's
      // WITH CHECK for every row here regardless of its own bankId, so no
      // single bankId argument is needed.
      await runAsPlatform(this.dataSource, () =>
        this.runRepo.save(
          rows.map((r) =>
            this.runRepo.create({ ...r, runBatchId, triggeredBy, triggeredByUserId }),
          ),
        ),
      );

      // Email/SMS copies go out only now — after every database write above,
      // and outside any transaction (a manual "Run now" is inside the
      // request's), so a slow mail server never holds one open.
      if (outbox.length > 0) {
        AfterCommit.add(() => {
          // Each notice goes out in the wording chosen on the Messages page.
          const requests: MessageRequest[] = outbox.filter((n) => n.message).map((n) => ({
            event: n.message!.event,
            bankId: n.bankId,
            branchId: n.branchId ?? null,
            to: { userId: n.userId, email: n.email, phone: n.phone },
            values: n.message!.values,
            link: n.link,
            channels: n.message!.emailOnly ? ['EMAIL'] : undefined,
            legacyVars: n.sms?.vars,
          }));
          const plain = outbox.filter((n) => !n.message);
          runInTransaction(async () => {
            if (requests.length) await this.messageCenter.send(requests, 'Billing reminders');
            if (plain.length) await this.noticeDelivery.deliver(plain, 'Billing reminders');
          }, {
            propagation: Propagation.NOT_SUPPORTED,
          }).catch((e) => this.logger.error(`[BILLING_REMINDER] email/SMS delivery failed: ${getErrorMessage(e)}`));
        });
      }

      return { subscriptionsChecked, remindersSent, errors: platformErrors };
    } catch (error) {
      // A whole-run catastrophic failure (a query/persist step outside the
      // per-subscription try/catch above threw). The CRON path has no HTTP
      // request/response cycle to observe it, so it's logged directly here;
      // the MANUAL ("Run Now") path re-throws so the caller still gets a
      // real error response.
      if (triggeredBy === 'CRON') {
        this.logger.error(
          `[BILLING_REMINDER_CRON_FAILED] run failed before completing: ${getErrorMessage(error)}`,
        );
      }
      throw error;
    }
  }
}
