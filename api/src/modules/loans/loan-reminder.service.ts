import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { alertMoney } from '../notifications/alert-values';
import { CodedBadRequestException, CodedNotFoundException } from '../../common/utils/coded-exception.util';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { runAsPlatform } from '../../common/tenant/run-as-platform.util';
import { AfterCommit } from '../../common/tenant/after-commit';
import { randomUUID } from 'crypto';

import { LoanApplicationEntity } from './entities/loan-application.entity';
import { AccountEntity } from '../accounting/entities/account.entity';
import { CustomerEntity } from '../customers/entities/customer.entity';
import { UserEntity } from '../users/entities/user.entity';
import { BankEntity } from '../banks/entities/bank.entity';
import {
  LoanReminderRunEntity,
  LoanReminderRunDetailItem,
} from './entities/loan-reminder-run.entity';
import { LoanReminderLogEntity } from './entities/loan-reminder-log.entity';
import { classifyLoanRisk, LoanRiskBucket } from './loan-risk.util';
import { NotificationsService } from '../notifications/notifications.service';
import { GlobalSettingsService } from '../global-settings/global-settings.service';
import { SettingType } from '../global-settings/dto/global-setting.dto';
import { MailService } from '../../common/mail/mail.service';
import {
  JobFrequency,
  buildCronExpression,
  assertValidFrequency,
} from '../../common/utils/cron-frequency.util';
import { getErrorMessage } from '../../common/utils/error-handler.util';
import { SystemLoggingService } from '../system-logs/system-logging.service';
import { BankingMessagesService } from '../message-templates/banking-messages.service';

const SCHEDULE_SETTING_KEY = 'LOAN_REMINDER_SCHEDULE';
const PLATFORM_CRON_NAME = 'loan-reminder-platform';

export interface LoanReminderScheduleState {
  hour: number;
  minute: number;
  isPaused: boolean;
  frequency: JobFrequency;
}

export interface LoanReminderRunResult {
  loansChecked: number;
  remindersSent: number;
  staffNotified: number;
  // `id` is a human-readable loanNumber, never the raw database UUID — the
  // System Jobs admin page shows this directly to a viewer with no way to
  // look up what a UUID means.
  errors: { id: string; message: string }[];
}

export interface LoanReminderRunFilters {
  limit?: number;
  offset?: number;
  bankId?: string;
  dateFrom?: string;
  dateTo?: string;
}

export interface SendOutcome {
  emailSent: boolean;
  /** The customer's message goes out once the request has saved. */
  emailQueued?: boolean;
  staffNotifiedCount: number;
  errorMessage: string | null;
}

interface CustomerOutcome {
  emailSent: boolean;
  errorMessage: string | null;
}

// English-only action hints, mirroring the portal's RISK.*_ACTION i18n
// strings (account-detail.component.ts's loanRiskBucket()) — kept as plain
// hardcoded text here rather than shared i18n keys, matching every other
// backend-composed notification/email in this app (see
// BillingReminderService.composeMessage()'s equally hardcoded English
// titles/bodies).
const ACTION_HINTS: Record<LoanRiskBucket['code'], string> = {
  SMA_0: 'Send the customer a payment reminder.',
  SMA_1: 'A call or in-person follow-up is now advisable.',
  SMA_2: 'Escalate to collections — high risk of NPA classification within days.',
  SUBSTANDARD: 'Classify as NPA and route to the collections/recovery team.',
  DOUBTFUL: 'Long-overdue NPA — escalate for recovery/legal action or write-off review.',
};

/** The same stage names and next steps in Kannada and Hindi, for in-app alerts. */
const BUCKET_LABELS_I18N: Record<LoanRiskBucket['code'], { en: string; kn: string; hi: string }> = {
  SMA_0: { en: 'Early Overdue (SMA-0)', kn: 'ಆರಂಭಿಕ ಬಾಕಿ (SMA-0)', hi: 'प्रारंभिक बकाया (SMA-0)' },
  SMA_1: { en: 'Overdue 31–60 Days (SMA-1)', kn: '31–60 ದಿನ ಬಾಕಿ (SMA-1)', hi: '31–60 दिन बकाया (SMA-1)' },
  SMA_2: { en: 'Overdue 61–90 Days (SMA-2)', kn: '61–90 ದಿನ ಬಾಕಿ (SMA-2)', hi: '61–90 दिन बकाया (SMA-2)' },
  SUBSTANDARD: { en: 'NPA — Substandard', kn: 'ಎನ್‌ಪಿಎ — ಕೆಳಮಟ್ಟದ', hi: 'एनपीए — अवमानक' },
  DOUBTFUL: { en: 'NPA — Doubtful', kn: 'ಎನ್‌ಪಿಎ — ಸಂದೇಹಾಸ್ಪದ', hi: 'एनपीए — संदिग्ध' },
};
const ACTION_HINTS_I18N: Record<LoanRiskBucket['code'], { en: string; kn: string; hi: string }> = {
  SMA_0: { en: 'Send the customer a payment reminder.', kn: 'ಗ್ರಾಹಕರಿಗೆ ಪಾವತಿ ಜ್ಞಾಪನೆ ಕಳುಹಿಸಿ.', hi: 'ग्राहक को भुगतान अनुस्मारक भेजें।' },
  SMA_1: { en: 'A call or in-person follow-up is now advisable.', kn: 'ಈಗ ಕರೆ ಅಥವಾ ಖುದ್ದು ಭೇಟಿ ಮೂಲಕ ಅನುಸರಣೆ ಮಾಡುವುದು ಸೂಕ್ತ.', hi: 'अब फ़ोन या व्यक्तिगत रूप से संपर्क करना उचित है।' },
  SMA_2: { en: 'Escalate to collections — high risk of NPA classification within days.', kn: 'ವಸೂಲಾತಿ ತಂಡಕ್ಕೆ ಒಪ್ಪಿಸಿ — ಕೆಲವೇ ದಿನಗಳಲ್ಲಿ ಎನ್‌ಪಿಎ ಆಗುವ ಅಪಾಯ ಹೆಚ್ಚು.', hi: 'वसूली टीम को सौंपें — कुछ ही दिनों में एनपीए होने का जोखिम अधिक है।' },
  SUBSTANDARD: { en: 'Classify as NPA and route to the collections/recovery team.', kn: 'ಎನ್‌ಪಿಎ ಎಂದು ವರ್ಗೀಕರಿಸಿ ವಸೂಲಾತಿ ತಂಡಕ್ಕೆ ಒಪ್ಪಿಸಿ.', hi: 'एनपीए के रूप में वर्गीकृत करें और वसूली टीम को सौंपें।' },
  DOUBTFUL: { en: 'Long-overdue NPA — escalate for recovery/legal action or write-off review.', kn: 'ದೀರ್ಘ ಬಾಕಿ ಎನ್‌ಪಿಎ — ವಸೂಲಾತಿ/ಕಾನೂನು ಕ್ರಮ ಅಥವಾ ಮನ್ನಾ ಪರಿಶೀಲನೆಗೆ ಒಪ್ಪಿಸಿ.', hi: 'लंबे समय से बकाया एनपीए — वसूली/कानूनी कार्रवाई या बट्टे खाते की समीक्षा के लिए भेजें।' },
};

const BUCKET_LABELS: Record<LoanRiskBucket['code'], string> = {
  SMA_0: 'Early Overdue (SMA-0)',
  SMA_1: 'Overdue 31–60 Days (SMA-1)',
  SMA_2: 'Overdue 61–90 Days (SMA-2)',
  SUBSTANDARD: 'NPA — Substandard',
  DOUBTFUL: 'NPA — Doubtful',
};

/**
 * OVERDUE-LOAN REMINDERS
 *
 * Closes a real gap: none of this app's three existing scheduled jobs
 * (interest crediting, deposit renewal, billing reminder) ever notify
 * anyone when a CUSTOMER's loan goes overdue — see this feature's own PR
 * discussion. This job does two things per overdue loan, once per sweep:
 *  1. Emails the customer directly (their only channel today — `channel` on
 *     LoanReminderLogEntity is a plain string specifically so SMS/push/
 *     WhatsApp can be added later as new string values + new send
 *     implementations, no schema change needed).
 *  2. In-app-notifies that loan's own branch staff (+ the bank's own
 *     bank-level admins) — an operational nudge, not a managers-only
 *     alert like BillingReminderService's (this is "someone should follow
 *     up," not "the bank owes the platform money").
 *
 * Structurally mirrors BillingReminderService almost exactly (same
 * SchedulerRegistry/dynamic-CronJob schedule, same platform-total +
 * per-bank run-row fan-out) since both are fundamentally "reminder" jobs,
 * not "credit/renew money" jobs — platform-tier only, no bank-tier
 * schedule (a Bank Admin has no reason to run a DIFFERENT sweep than every
 * other bank; the sweep already only ever touches that bank's own loans).
 *
 * Genuinely new, opt-in-only feature (unlike BillingReminderService, which
 * self-seeds because it existed before this scheduling infra did) — no
 * schedule exists until a Platform Owner deliberately sets one via the
 * System Jobs page, same "opt-in tier, neither active by default"
 * convention as InterestCreditingService/DepositRenewalService.
 *
 * Fires daily for every overdue loan regardless of bucket — same "reminders
 * fire daily from day 1 overdue regardless" convention as
 * BillingReminderService, so a loan doesn't go quiet just because its
 * bucket hasn't changed since yesterday.
 */
@Injectable()
export class LoanReminderService implements OnModuleInit {
  private readonly logger = new Logger(LoanReminderService.name);

  constructor(
    @InjectRepository(LoanApplicationEntity)
    private readonly loanRepo: Repository<LoanApplicationEntity>,
    @InjectRepository(AccountEntity)
    private readonly accountRepo: Repository<AccountEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(BankEntity)
    private readonly bankRepo: Repository<BankEntity>,
    @InjectRepository(LoanReminderRunEntity)
    private readonly runRepo: Repository<LoanReminderRunEntity>,
    @InjectRepository(LoanReminderLogEntity)
    private readonly logRepo: Repository<LoanReminderLogEntity>,
    private readonly bankingMessages: BankingMessagesService,
    private readonly notificationsService: NotificationsService,
    private readonly mailService: MailService,
    private readonly globalSettings: GlobalSettingsService,
    private readonly schedulerRegistry: SchedulerRegistry,
    private readonly dataSource: DataSource,
    private readonly systemLogging: SystemLoggingService,
  ) {}

  async onModuleInit() {
    const platform = await this.getPlatformSchedule();
    if (!platform || platform.isPaused) return; // genuinely opt-in — see class comment
    this.registerCron(platform.frequency, platform.hour, platform.minute);
  }

  private executeCron() {
    this.run('CRON').then((result) => {
      this.logger.log(
        `[LOAN_REMINDER] checked ${result.loansChecked} loan(s), sent ${result.remindersSent} email reminder(s), notified ${result.staffNotified} staff, errors: ${result.errors.length}`,
      );
    }).catch((e: unknown) => {
      this.logger.error(`[LOAN_REMINDER_CRON_FAILED] ${getErrorMessage(e)}`);
    });
  }

  private validateTime(hour: number, minute: number) {
    if (!Number.isInteger(hour) || hour < 0 || hour > 23)
      throw new CodedBadRequestException('LOAN_REMINDER.HOUR_INVALID', 'hour must be 0-23.');
    if (!Number.isInteger(minute) || minute < 0 || minute > 59)
      throw new CodedBadRequestException('LOAN_REMINDER.MINUTE_INVALID', 'minute must be 0-59.');
  }

  // ───────────────── Platform-tier schedule (Platform Owner only) ─────────────────

  async getPlatformSchedule(): Promise<LoanReminderScheduleState | null> {
    const settings = await this.globalSettings.getAllSettings();
    const raw = settings[SCHEDULE_SETTING_KEY];
    if (!raw || typeof raw !== 'object') return null;
    const { hour, minute, isPaused, frequency } = raw;
    if (
      !Number.isInteger(hour) || hour < 0 || hour > 23 ||
      !Number.isInteger(minute) || minute < 0 || minute > 59
    )
      return null;
    const resolvedFrequency: JobFrequency = frequency ?? 'DAILY';
    assertValidFrequency(resolvedFrequency);
    return { hour, minute, isPaused: !!isPaused, frequency: resolvedFrequency };
  }

  async setPlatformSchedule(
    hour: number,
    minute: number,
    adminId: string,
    params?: { frequency?: JobFrequency },
  ): Promise<LoanReminderScheduleState> {
    this.validateTime(hour, minute);
    const frequency: JobFrequency = params?.frequency ?? 'DAILY';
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
          description: 'Platform-wide overdue-loan reminder sweep schedule.',
        },
        adminId,
      );
    }
    this.registerCron(frequency, hour, minute);
    this.logger.log(`[LOAN_REMINDER] platform schedule set to ${hour}:${minute} (${frequency}) by ${adminId}`);
    return { hour, minute, isPaused: false, frequency };
  }

  async setPlatformPaused(isPaused: boolean, adminId: string): Promise<LoanReminderScheduleState> {
    const current = await this.getPlatformSchedule();
    if (!current)
      throw new CodedBadRequestException(
        'LOAN_REMINDER.NO_SCHEDULE_TO_PAUSE',
        'No schedule exists to pause/resume — schedule one first.',
      );
    const value = JSON.stringify({ ...current, isPaused });
    await this.globalSettings.updateSetting(SCHEDULE_SETTING_KEY, { value, type: SettingType.JSON }, adminId);
    if (isPaused) this.unregisterCron();
    else this.registerCron(current.frequency, current.hour, current.minute);
    this.logger.log(`[LOAN_REMINDER] platform schedule ${isPaused ? 'paused' : 'resumed'} by ${adminId}`);
    return { ...current, isPaused };
  }

  async cancelPlatformSchedule(adminId: string): Promise<void> {
    await this.globalSettings.deleteSetting(SCHEDULE_SETTING_KEY);
    this.unregisterCron();
    this.logger.log(`[LOAN_REMINDER] platform schedule cancelled by ${adminId}`);
  }

  private registerCron(frequency: JobFrequency, hour: number, minute: number) {
    this.unregisterCron();
    const cronExpression = buildCronExpression(frequency, hour, minute);
    const job = new CronJob(cronExpression, () => this.executeCron());
    this.schedulerRegistry.addCronJob(PLATFORM_CRON_NAME, job as any);
    job.start();
  }

  private unregisterCron() {
    if (this.schedulerRegistry.doesExist('cron', PLATFORM_CRON_NAME)) {
      this.schedulerRegistry.deleteCronJob(PLATFORM_CRON_NAME);
    }
  }

  /** Whole calendar days a loan is past its due date — ignores time-of-day,
   * same convention as the portal's dueDateStatus()/ReportsService's own NPA
   * derivation. Negative/zero = not overdue. */
  private daysOverdue(dueDate: Date, now: Date): number {
    const d = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate());
    const n = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((n.getTime() - d.getTime()) / 86400000);
  }

  private composeEmail(
    loan: LoanApplicationEntity,
    account: AccountEntity,
    bucket: LoanRiskBucket,
    overdueDays: number,
  ): { subject: string; text: string } {
    const customerName = loan.customer
      ? `${loan.customer.firstName} ${loan.customer.lastName}`.trim()
      : 'Customer';
    const principal = Number(loan.principalOutstanding ?? 0);
    const interest = Number(loan.interestOutstanding ?? 0);
    const total = Number((principal + interest).toFixed(2));
    const dueDateLabel = loan.dueDate
      ? new Date(loan.dueDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
      : '—';

    const subject = `Payment reminder: loan ${account.accountNumber} is ${overdueDays} day(s) overdue`;
    const text =
      `Dear ${customerName},\n\n` +
      `This is a reminder that your loan account ${account.accountNumber} has an outstanding payment that is now ${overdueDays} day(s) past its due date of ${dueDateLabel}.\n\n` +
      `Outstanding amount: ₹${total.toFixed(2)}\n` +
      `  Principal: ₹${principal.toFixed(2)}\n` +
      `  Interest: ₹${interest.toFixed(2)}\n\n` +
      `Please arrange payment at your earliest convenience to avoid further penal interest charges. If you have already made this payment, please disregard this notice.\n`;
    return { subject, text };
  }

  /** Core send for ONE loan — shared by the sweep (CRON) and the per-account
   * "Send Reminder"/"Resend" button on account-detail (MANUAL). Does not
   * itself decide tenant scope/RLS context — the caller (run() for CRON via
   * runAsPlatform, or the controller for MANUAL, already inside the
   * request's own ambient transaction) is responsible for that, same
   * division of concern as BillingReminderService.notifyManagers(). Always
   * writes a LoanReminderLogEntity row, success or failure, so "last
   * attempted" never silently disappears. */
  async sendReminderForLoan(
    loan: LoanApplicationEntity,
    account: AccountEntity,
    bucket: LoanRiskBucket,
    overdueDays: number,
    triggeredBy: 'CRON' | 'MANUAL',
    triggeredByUserId: string | null,
    customerResult?: CustomerOutcome,
  ): Promise<SendOutcome> {
    const recipientEmail = loan.customer?.email ?? null;
    // The customer's email/SMS waits on someone else's server, which can take
    // longer than the database lets a transaction sit idle (30 s). So it is
    // never sent with a transaction open: the sweep sends it before opening
    // one (customerResult), a button press sends it after the request commits.
    const deferCustomer = !customerResult && AfterCommit.active() && this.hasContact(loan);
    const customer: CustomerOutcome = customerResult
      ?? (deferCustomer ? { emailSent: false, errorMessage: null } : await this.sendToCustomer(loan, account.accountNumber, overdueDays));
    const emailSent = customer.emailSent;
    const errorMessage = customer.errorMessage;

    // Who follows up an overdue loan: the loan officer who made it, the
    // branch's managers, and bank-level managers (the bank admin). Not every
    // teller and auditor — they cannot act on it. notify() also drops anyone
    // whose role cannot open the loan account.
    const candidates = await this.userRepo
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.role', 'role')
      .where('user.isActive = true')
      .andWhere('((user.branchId = :branchId) OR (user.bankId = :bankId AND user.branchId IS NULL))', {
        branchId: loan.branchId,
        bankId: loan.bankId,
      })
      .getMany();
    const staff = candidates.filter((u: any) =>
      u.id === loan.makerId
      || (u.branchId === loan.branchId && u.role?.permissions?.hierarchy?.managerTier === true)
      // bank admins: bank-level, top of the bank's chart (L2)
      || (!u.branchId && u.hierarchyLevel === 'L2'));

    const customerName = loan.customer ? `${loan.customer.firstName} ${loan.customer.lastName}`.trim() : 'Customer';
    const total = Number((Number(loan.principalOutstanding ?? 0) + Number(loan.interestOutstanding ?? 0)).toFixed(2));
    const staffTitle = `Loan overdue — ${BUCKET_LABELS[bucket.code]}`;
    const staffMessage = `${customerName}'s loan ${account.accountNumber} is ${overdueDays} day(s) overdue (₹${total.toFixed(2)} outstanding). ${ACTION_HINTS[bucket.code]}`;
    let staffNotified = 0;
    for (const member of staff) {
      const outcome = await this.notificationsService.notify(member.id, {
        type: 'LOAN_OVERDUE_REMINDER',
        title: staffTitle,
        message: staffMessage,
        // Rewritten per person by notify(): branch staff get /branch/accounts/…
        link: `/banks/${loan.bankId}/branches/${loan.branchId}/accounts/${account.id}`,
        alert: 'INAPP_LOAN_OVERDUE',
        values: {
          'alert.name': customerName, 'alert.account': account.accountNumber, 'alert.days': overdueDays,
          'alert.amount': alertMoney(total), 'alert.stage': BUCKET_LABELS_I18N[bucket.code], 'alert.action': ACTION_HINTS_I18N[bucket.code],
        },
      }, triggeredByUserId ?? undefined);
      if (outcome === 'SENT') staffNotified++;
    }
    // Email/SMS "please follow up" only to whoever made the loan and the
    // branch's managers.
    const followUp = staff.filter((u: any) => u.id === loan.makerId || (u.branchId === loan.branchId && u.role?.permissions?.hierarchy?.managerTier === true));
    this.bankingMessages.loanOverdueStaff(loan, account.accountNumber, overdueDays, followUp, `/banks/${loan.bankId}/branches/${loan.branchId}/accounts/${account.id}`);

    const log = await this.logRepo.save(
      this.logRepo.create({
        bankId: loan.bankId,
        branchId: loan.branchId,
        accountId: account.id,
        loanApplicationId: loan.id,
        riskBucket: bucket.code,
        daysOverdue: overdueDays,
        channel: 'EMAIL',
        recipientEmail,
        emailSent,
        staffNotifiedCount: staffNotified,
        errorMessage,
        triggeredBy,
        // BaseBankingEntity types createdBy/updatedBy as plain `string`
        // (the DB column is nullable, but a real user action always sets
        // it) — this is the one place that's genuinely null (a CRON-
        // triggered sweep has no acting user), hence `?? undefined` rather
        // than passing `null` through and fighting TypeORM's create()
        // overload resolution.
        createdBy: triggeredByUserId ?? undefined,
        updatedBy: triggeredByUserId ?? undefined,
      }),
    );

    if (deferCustomer) {
      AfterCommit.add(() => {
        this.sendToCustomer(loan, account.accountNumber, overdueDays)
          .then((r) => runAsPlatform(this.dataSource, () => this.logRepo.update(log.id, { emailSent: r.emailSent, errorMessage: r.errorMessage }), loan.bankId))
          .catch((e) => this.logger.warn(`Overdue reminder for loan ${loan.id}: ${getErrorMessage(e)}`));
      });
    }

    return { emailSent, emailQueued: deferCustomer, staffNotifiedCount: staffNotified, errorMessage };
  }

  private hasContact(loan: LoanApplicationEntity): boolean {
    return !!(loan.customer?.email || loan.customer?.phoneNumber);
  }

  /** The member's own reminder (email/SMS/WhatsApp from the Messages page).
   * Call it with no transaction open. Never throws. */
  private async sendToCustomer(loan: LoanApplicationEntity, accountNumber: string, overdueDays: number): Promise<CustomerOutcome> {
    if (!this.hasContact(loan)) return { emailSent: false, errorMessage: 'No email or mobile number on file for this customer.' };
    try {
      const tally = await this.bankingMessages.loanOverdueNow(loan, accountNumber, overdueDays, 'Loan overdue reminder');
      const sent = tally.sent + tally.queued > 0;
      return { emailSent: sent, errorMessage: sent ? null : 'No message went out: the reminder is switched off on the Messages page, or email/SMS is not set up.' };
    } catch (e: unknown) {
      return { emailSent: false, errorMessage: getErrorMessage(e) };
    }
  }

  /** Manual single-loan retrigger — the account-detail "Send Reminder"/
   * "Resend" button. Throws if the loan isn't actually overdue (nothing to
   * remind about) rather than silently no-opting, so a staff member gets a
   * clear reason if the button is somehow reachable on a current loan. */
  async sendReminderForAccount(
    bankId: string,
    branchId: string,
    accountId: string,
    userId: string,
  ): Promise<{ bucket: string; daysOverdue: number } & SendOutcome> {
    const account = await this.accountRepo.findOne({ where: { id: accountId, bankId, branchId } });
    if (!account) throw new CodedNotFoundException('ACCOUNTS.NOT_FOUND', 'Account not found.');
    const loan = await this.loanRepo.findOne({
      where: { loanAccountId: accountId, bankId, status: 'DISBURSED' as any },
      relations: ['customer'],
    });
    if (!loan || !loan.dueDate)
      throw new CodedBadRequestException('LOAN_REMINDER.NOT_A_LIVE_LOAN', 'This account has no live, due-dated loan to remind about.');

    const overdueDays = this.daysOverdue(new Date(loan.dueDate), new Date());
    const bucket = classifyLoanRisk(overdueDays);
    if (!bucket)
      throw new CodedBadRequestException('LOAN_REMINDER.NOT_OVERDUE', 'This loan is not overdue — there is nothing to remind about.');

    const outcome = await this.sendReminderForLoan(loan, account, bucket, overdueDays, 'MANUAL', userId);
    return { bucket: bucket.code, daysOverdue: overdueDays, ...outcome };
  }

  /** Most recent reminder ever sent/attempted for this account (any
   * trigger) — backs account-detail's "last sent on X" display. Null =
   * never attempted. */
  async getLastReminder(bankId: string, branchId: string, accountId: string): Promise<LoanReminderLogEntity | null> {
    return this.logRepo.findOne({
      where: { bankId, branchId, accountId },
      relations: ['creator'],
      order: { createdAt: 'DESC' },
    });
  }

  /** Every reminder ever sent/attempted for this account, most recent
   * first, paginated — backs the account-detail "View Reminder History"
   * modal so staff can see not just the last attempt but the full count
   * and pattern (how many, which channel, cron vs manual, sent vs
   * failed). */
  async listReminders(
    bankId: string,
    branchId: string,
    accountId: string,
    filters: { limit: number; offset: number },
  ): Promise<{ data: LoanReminderLogEntity[]; total: number }> {
    const [data, total] = await this.logRepo.findAndCount({
      where: { bankId, branchId, accountId },
      relations: ['creator'],
      order: { createdAt: 'DESC' },
      skip: filters.offset,
      take: filters.limit,
    });
    return { data, total };
  }

  /** Callable directly (manual "Run Now" on System Jobs) as well as by the
   * cron handler. Always platform-wide (see class comment) — persists a
   * platform-total row PLUS one row per bank actually touched, all sharing
   * one runBatchId, same fan-out as BillingReminderService.run(). */
  async run(
    triggeredBy: 'CRON' | 'MANUAL' = 'CRON',
    triggeredByUserId: string | null = null,
  ): Promise<LoanReminderRunResult> {
    try {
      const loans = await runAsPlatform(this.dataSource, () =>
        this.loanRepo
          .createQueryBuilder('loan')
          .leftJoinAndSelect('loan.customer', 'customer')
          .where('loan.status = :status', { status: 'DISBURSED' })
          .andWhere('loan.principalOutstanding IS NOT NULL')
          .andWhere('loan.loanAccountId IS NOT NULL')
          .andWhere('loan.dueDate IS NOT NULL')
          .getMany(),
      );
      const now = new Date();
      const runBatchId = randomUUID();

      let loansChecked = 0;
      let remindersSent = 0;
      let staffNotified = 0;
      const platformErrors: { id: string; message: string }[] = [];
      const platformDetails: LoanReminderRunDetailItem[] = [];
      const byBank = new Map<string, { loansChecked: number; remindersSent: number; staffNotified: number }>();
      const bankErrors = new Map<string, { id: string; message: string }[]>();
      const bankDetails = new Map<string, LoanReminderRunDetailItem[]>();
      const bankNameCache = new Map<string, string | null>();

      for (const loan of loans) {
        loansChecked++;
        if (!byBank.has(loan.bankId)) byBank.set(loan.bankId, { loansChecked: 0, remindersSent: 0, staffNotified: 0 });
        byBank.get(loan.bankId)!.loansChecked++;

        try {
          const overdueDays = this.daysOverdue(new Date(loan.dueDate!), now);
          const bucket = classifyLoanRisk(overdueDays);
          if (!bucket) continue;

          const account = await runAsPlatform(this.dataSource, () => this.accountRepo.findOne({ where: { id: loan.loanAccountId! } }), loan.bankId);
          if (!account) continue;
          // Customer first, with no transaction open (see sendReminderForLoan).
          const customer = await this.sendToCustomer(loan, account.accountNumber, overdueDays);
          const outcome = await runAsPlatform(
            this.dataSource,
            () => this.sendReminderForLoan(loan, account, bucket, overdueDays, triggeredBy, triggeredByUserId, customer),
            loan.bankId,
          );
          if (!outcome) continue;

          if (outcome.emailSent) {
            remindersSent++;
            byBank.get(loan.bankId)!.remindersSent++;
          }
          staffNotified += outcome.staffNotifiedCount;
          byBank.get(loan.bankId)!.staffNotified += outcome.staffNotifiedCount;

          if (!bankNameCache.has(loan.bankId)) {
            const bank = await runAsPlatform(this.dataSource, () => this.bankRepo.findOne({ where: { id: loan.bankId } }), loan.bankId);
            bankNameCache.set(loan.bankId, bank?.name ?? null);
          }

          const detailItem: LoanReminderRunDetailItem = {
            bankId: loan.bankId,
            bankName: bankNameCache.get(loan.bankId) ?? null,
            loanId: loan.id,
            loanNumber: loan.loanNumber,
            accountId: loan.loanAccountId!,
            customerName: loan.customer ? `${loan.customer.firstName} ${loan.customer.lastName}`.trim() : null,
            riskBucket: bucket.code,
            daysOverdue: overdueDays,
            emailSent: outcome.emailSent,
            staffNotifiedCount: outcome.staffNotifiedCount,
          };
          platformDetails.push(detailItem);
          if (!bankDetails.has(loan.bankId)) bankDetails.set(loan.bankId, []);
          bankDetails.get(loan.bankId)!.push(detailItem);

          if (outcome.errorMessage) {
            const err = { id: loan.loanNumber ?? loan.id, message: outcome.errorMessage };
            platformErrors.push(err);
            if (!bankErrors.has(loan.bankId)) bankErrors.set(loan.bankId, []);
            bankErrors.get(loan.bankId)!.push(err);
          }
        } catch (e: unknown) {
          const err = { id: loan.loanNumber ?? loan.id, message: getErrorMessage(e) };
          platformErrors.push(err);
          if (!bankErrors.has(loan.bankId)) bankErrors.set(loan.bankId, []);
          bankErrors.get(loan.bankId)!.push(err);
        }
      }

      const rows: Partial<LoanReminderRunEntity>[] = [
        { bankId: null, loansChecked, remindersSent, staffNotified, errors: platformErrors, details: platformDetails },
        ...Array.from(byBank.entries()).map(([bankId, totals]) => ({
          ...totals,
          bankId,
          errors: bankErrors.get(bankId) ?? [],
          details: bankDetails.get(bankId) ?? [],
        })),
      ];
      // Tier C, mixing a bankId:null platform-total row with per-bank
      // rows — needs platform_scope='on' for the null-bankId row's WITH
      // CHECK to pass, same reasoning as BillingReminderService.run()'s
      // equivalent save.
      await runAsPlatform(this.dataSource, () =>
        this.runRepo.save(rows.map((r) => this.runRepo.create({ ...r, runBatchId, triggeredBy, triggeredByUserId }))),
      );

      return { loansChecked, remindersSent, staffNotified, errors: platformErrors };
    } catch (error: any) {
      if (triggeredBy === 'CRON') {
        await this.systemLogging.logError({
          severity: 'CRITICAL',
          category: 'SCHEDULED_JOB',
          message: 'Loan-reminder sweep failed before completing.',
          error,
          operation: 'Loan Reminder Job',
          bankId: null,
        });
      }
      throw error;
    }
  }

  async getRun(id: string): Promise<LoanReminderRunEntity | null> {
    return this.runRepo.findOne({ where: { id } });
  }

  /** Recent runs, most recent first, paginated and optionally filtered to a
   * bank — backs the System Jobs monitoring page. Mirrors
   * BillingReminderService.listRuns()'s exact convention: with no bank
   * filter, returns the platform-total row per run, not every bank's row. */
  async listRuns(filters: LoanReminderRunFilters = {}): Promise<{ data: any[]; total: number }> {
    const qb = this.runRepo
      .createQueryBuilder('r')
      .leftJoin(BankEntity, 'bank', 'bank.id = r.bankId')
      .addSelect(['bank.id', 'bank.name']);

    if (filters.bankId) qb.andWhere('r.bankId = :bankId', { bankId: filters.bankId });
    else qb.andWhere('r.bankId IS NULL');

    if (filters.dateFrom) qb.andWhere('r.runAt >= :dateFrom', { dateFrom: filters.dateFrom });
    if (filters.dateTo) qb.andWhere('r.runAt <= :dateTo', { dateTo: filters.dateTo });

    qb.orderBy('r.runAt', 'DESC')
      .skip(filters.offset ?? 0)
      .take(filters.limit ?? 20);

    const [rawRuns, total] = await Promise.all([
      qb.getRawAndEntities(),
      qb.getCount(),
    ]);
    const data = rawRuns.entities.map((run, i) => ({
      ...run,
      bank: rawRuns.raw[i]['bank_id'] ? { id: rawRuns.raw[i]['bank_id'], name: rawRuns.raw[i]['bank_name'] } : null,
    }));
    return { data, total };
  }
}
