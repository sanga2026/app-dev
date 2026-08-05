import {
  Injectable,
  Logger,
  OnModuleInit,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, LessThanOrEqual, Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { AccountEntity, AccountStatus } from './entities/account.entity';
import { AccountProductEntity } from '../account-products/entities/account-product.entity';
import { renewDeposit, toLocalDateString } from './interest-realization.util';
import { RENEWABLE_DEPOSIT_TYPES } from './deposit-interest.util';
import {
  DepositRenewalRunEntity,
  DepositRenewalRunDetailItem,
} from './entities/deposit-renewal-run.entity';
import { BankDepositRenewalScheduleEntity } from './entities/bank-deposit-renewal-schedule.entity';
import { GlobalSettingsService } from '../global-settings/global-settings.service';
import { SettingType } from '../global-settings/dto/global-setting.dto';
import { BankEntity } from '../banks/entities/bank.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { FeatureAccessService } from '../feature-access/feature-access.service';
import { SystemLoggingService } from '../system-logs/system-logging.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  JobFrequency,
  buildCronExpression,
  assertValidFrequency,
} from '../../common/utils/cron-frequency.util';
import { getErrorMessage } from '../../common/utils/error-handler.util';

// Same key-naming/setting-shape convention as InterestCreditingService — see
// that file for the full rationale (atomic {hour,minute,isPaused} JSON,
// absent key = never scheduled, no default).
const SCHEDULE_SETTING_KEY = 'DEPOSIT_RENEWAL_SCHEDULE';
const PLATFORM_CRON_NAME = 'deposit-renewal-platform';
const bankCronName = (bankId: string) => `deposit-renewal-bank-${bankId}`;
// Reuses the SAME 'bank-job-scheduling' Feature Access key as interest
// crediting — both are "can this bank run its own scheduled jobs" and a
// platform operator that disables job scheduling for a bank means both, not
// one at a time.
const FEATURE_KEY = 'bank-job-scheduling';

// This job's full configurable "signature" — see interest-crediting.service.ts's
// ScheduleState for the same "defaults match pre-existing hardcoded
// behavior" principle.
export interface ScheduleState {
  hour: number;
  minute: number;
  isPaused: boolean;
  frequency: JobFrequency;
  notifyOnRenewal: boolean;
}

interface Totals {
  maturedAccountsChecked: number;
  accountsRenewed: number;
  totalInterestRealized: number;
}
const zeroTotals = (): Totals => ({
  maturedAccountsChecked: 0,
  accountsRenewed: 0,
  totalInterestRealized: 0,
});

export interface DepositRenewalRunResult extends Totals {
  errors: { id: string; message: string }[];
}

export interface DepositRenewalRunFilters {
  limit?: number;
  offset?: number;
  bankId?: string;
  branchId?: string;
  dateFrom?: string;
  dateTo?: string;
}

/**
 * Dedicated scheduled job for automatic FD/RD renewal — deliberately
 * separate from InterestCreditingService rather than folded into it (per
 * explicit product decision), because renewal has its own eligibility rule
 * (only accounts whose product has autoRenewalEnabled — most matured
 * deposits are NOT auto-renewed and instead wait for a branch staff member's
 * manual action on account-detail) and its own schedule.
 *
 * Every account this job touches goes through renewDeposit() in
 * interest-realization.util.ts — the exact same function
 * AccountsService.renew() calls for a manual renewal — so automatic and
 * manual renewals always apply identical math (interest realized as of the
 * original maturity date, new term starting the day after).
 *
 * Same two-tier opt-in schedule shape as InterestCreditingService (see that
 * file's doc comment for the full rationale): Platform tier (Super Admin,
 * one schedule covering every bank without its own) and Bank tier (Bank
 * Admin, Feature-Access-gated, one schedule per bank). Neither active by
 * default — an admin must explicitly define the schedule's parameters
 * (hour/minute) and turn it on; per-account eligibility (autoRenewalEnabled)
 * must also be explicitly opted into per product. A matured deposit whose
 * product isn't auto-renewal-enabled, or whose bank has no active schedule,
 * simply sits ACTIVE-but-matured until a human renews it manually — the
 * manual "Renew" button on account-detail is always available regardless of
 * any of this.
 */
@Injectable()
export class DepositRenewalService implements OnModuleInit {
  private readonly logger = new Logger(DepositRenewalService.name);

  constructor(
    @InjectRepository(AccountEntity)
    private readonly accountRepo: Repository<AccountEntity>,
    @InjectRepository(AccountProductEntity)
    private readonly productRepo: Repository<AccountProductEntity>,
    @InjectRepository(DepositRenewalRunEntity)
    private readonly runRepo: Repository<DepositRenewalRunEntity>,
    @InjectRepository(BankDepositRenewalScheduleEntity)
    private readonly bankScheduleRepo: Repository<BankDepositRenewalScheduleEntity>,
    private readonly dataSource: DataSource,
    private readonly schedulerRegistry: SchedulerRegistry,
    private readonly globalSettings: GlobalSettingsService,
    private readonly featureAccess: FeatureAccessService,
    private readonly systemLogging: SystemLoggingService,
    private readonly notifications: NotificationsService,
  ) {}

  async onModuleInit() {
    const platform = await this.getPlatformSchedule();
    if (platform && !platform.isPaused) {
      this.registerCron(
        PLATFORM_CRON_NAME,
        platform.frequency,
        platform.hour,
        platform.minute,
        () => {
          this.executeCron().catch((e: unknown) =>
            this.logger.error(
              `[DEPOSIT_RENEWAL_CRON_FAILED] ${getErrorMessage(e)}`,
            ),
          );
        },
      );
    }
    const bankSchedules = await this.bankScheduleRepo.find({
      where: { isPaused: false },
    });
    for (const s of bankSchedules) {
      this.registerCron(
        bankCronName(s.bankId),
        s.frequency as JobFrequency,
        s.hour,
        s.minute,
        () => {
          this.executeCron(s.bankId).catch((e: unknown) =>
            this.logger.error(
              `[DEPOSIT_RENEWAL_CRON_FAILED] bank=${s.bankId} ${getErrorMessage(e)}`,
            ),
          );
        },
      );
    }
  }

  private async executeCron(scopeBankId?: string) {
    const result = await this.run('CRON', null, scopeBankId);
    this.logger.log(
      `[DEPOSIT_RENEWAL]${scopeBankId ? ` bank=${scopeBankId}` : ' platform'} ` +
        `renewed: ${result.accountsRenewed}/${result.maturedAccountsChecked} ` +
        `(₹${result.totalInterestRealized.toFixed(2)} interest realized), errors: ${result.errors.length}`,
    );
  }

  private validateTime(hour: number, minute: number) {
    if (!Number.isInteger(hour) || hour < 0 || hour > 23)
      throw new BadRequestException('hour must be 0-23.');
    if (!Number.isInteger(minute) || minute < 0 || minute > 59)
      throw new BadRequestException('minute must be 0-59.');
  }

  /** See InterestCreditingService.resolveParams() for the "unspecified =
   * keep this job's original default" rationale. */
  private resolveParams(
    input?: Partial<Pick<ScheduleState, 'frequency' | 'notifyOnRenewal'>>,
  ) {
    const frequency = input?.frequency ?? 'DAILY';
    assertValidFrequency(frequency);
    return { frequency, notifyOnRenewal: input?.notifyOnRenewal ?? true };
  }

  private async assertBankFeatureAvailable(bankId: string) {
    const excluded =
      await this.featureAccess.getExcludedFeaturesForBank(bankId);
    if (excluded.includes(FEATURE_KEY)) {
      throw new ForbiddenException(
        'Bank-level job scheduling has been disabled for your institution by the platform.',
      );
    }
  }

  // ───────────────── Platform-tier schedule (Super Admin) ─────────────────

  async getPlatformSchedule(): Promise<ScheduleState | null> {
    const settings = await this.globalSettings.getAllSettings();
    const raw = settings[SCHEDULE_SETTING_KEY];
    if (!raw || typeof raw !== 'object') return null;
    const { hour, minute, isPaused } = raw;
    if (
      !Number.isInteger(hour) ||
      hour < 0 ||
      hour > 23 ||
      !Number.isInteger(minute) ||
      minute < 0 ||
      minute > 59
    )
      return null;
    return { hour, minute, isPaused: !!isPaused, ...this.resolveParams(raw) };
  }

  async setPlatformSchedule(
    hour: number,
    minute: number,
    adminId: string,
    params?: Partial<Pick<ScheduleState, 'frequency' | 'notifyOnRenewal'>>,
  ): Promise<ScheduleState> {
    this.validateTime(hour, minute);
    const resolved = this.resolveParams(params);
    const value = JSON.stringify({
      hour,
      minute,
      isPaused: false,
      ...resolved,
    });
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
          description:
            'Platform-wide deposit-renewal job schedule and parameters.',
        },
        adminId,
      );
    }
    this.registerCron(
      PLATFORM_CRON_NAME,
      resolved.frequency,
      hour,
      minute,
      () => {
        this.executeCron().catch((e: unknown) =>
          this.logger.error(
            `[DEPOSIT_RENEWAL_CRON_FAILED] ${getErrorMessage(e)}`,
          ),
        );
      },
    );
    this.logger.log(
      `[DEPOSIT_RENEWAL] platform schedule set to ${hour}:${minute} (${resolved.frequency}) by ${adminId}`,
    );
    return { hour, minute, isPaused: false, ...resolved };
  }

  async setPlatformPaused(
    isPaused: boolean,
    adminId: string,
  ): Promise<ScheduleState> {
    const current = await this.getPlatformSchedule();
    if (!current)
      throw new BadRequestException(
        'No platform schedule exists to pause/resume — schedule one first.',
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
              `[DEPOSIT_RENEWAL_CRON_FAILED] ${getErrorMessage(e)}`,
            ),
          );
        },
      );
    this.logger.log(
      `[DEPOSIT_RENEWAL] platform schedule ${isPaused ? 'paused' : 'resumed'} by ${adminId}`,
    );
    return { ...current, isPaused };
  }

  async cancelPlatformSchedule(adminId: string): Promise<void> {
    await this.globalSettings.deleteSetting(SCHEDULE_SETTING_KEY);
    this.unregisterCron(PLATFORM_CRON_NAME);
    this.logger.log(
      `[DEPOSIT_RENEWAL] platform schedule cancelled by ${adminId}`,
    );
  }

  // ───────────────── Bank-tier schedule (Bank Admin, Feature-Access-gated) ─────────────────

  async getBankSchedule(bankId: string): Promise<ScheduleState | null> {
    const row = await this.bankScheduleRepo.findOne({ where: { bankId } });
    return row
      ? {
          hour: row.hour,
          minute: row.minute,
          isPaused: row.isPaused,
          frequency: row.frequency as JobFrequency,
          notifyOnRenewal: row.notifyOnRenewal,
        }
      : null;
  }

  async setBankSchedule(
    bankId: string,
    hour: number,
    minute: number,
    userId: string,
    params?: Partial<Pick<ScheduleState, 'frequency' | 'notifyOnRenewal'>>,
  ): Promise<ScheduleState> {
    this.validateTime(hour, minute);
    const resolved = this.resolveParams(params);
    await this.assertBankFeatureAvailable(bankId);
    let row = await this.bankScheduleRepo.findOne({ where: { bankId } });
    if (row) {
      row.hour = hour;
      row.minute = minute;
      row.isPaused = false;
      row.updatedBy = userId;
      row.frequency = resolved.frequency;
      row.notifyOnRenewal = resolved.notifyOnRenewal;
    } else {
      row = this.bankScheduleRepo.create({
        bankId,
        hour,
        minute,
        isPaused: false,
        createdBy: userId,
        updatedBy: userId,
        ...resolved,
      });
    }
    await this.bankScheduleRepo.save(row);
    this.registerCron(
      bankCronName(bankId),
      resolved.frequency,
      hour,
      minute,
      () => {
        this.executeCron(bankId).catch((e: unknown) =>
          this.logger.error(
            `[DEPOSIT_RENEWAL_CRON_FAILED] bank=${bankId} ${getErrorMessage(e)}`,
          ),
        );
      },
    );
    this.logger.log(
      `[DEPOSIT_RENEWAL] bank ${bankId} schedule set to ${hour}:${minute} (${resolved.frequency}) by ${userId}`,
    );
    return { hour, minute, isPaused: false, ...resolved };
  }

  async setBankPaused(
    bankId: string,
    isPaused: boolean,
    userId: string,
  ): Promise<ScheduleState> {
    const row = await this.bankScheduleRepo.findOne({ where: { bankId } });
    if (!row)
      throw new BadRequestException(
        'No schedule exists for this bank to pause/resume — schedule one first.',
      );
    if (!isPaused) await this.assertBankFeatureAvailable(bankId);
    row.isPaused = isPaused;
    row.updatedBy = userId;
    await this.bankScheduleRepo.save(row);
    if (isPaused) this.unregisterCron(bankCronName(bankId));
    else
      this.registerCron(
        bankCronName(bankId),
        row.frequency as JobFrequency,
        row.hour,
        row.minute,
        () => {
          this.executeCron(bankId).catch((e: unknown) =>
            this.logger.error(
              `[DEPOSIT_RENEWAL_CRON_FAILED] bank=${bankId} ${getErrorMessage(e)}`,
            ),
          );
        },
      );
    this.logger.log(
      `[DEPOSIT_RENEWAL] bank ${bankId} schedule ${isPaused ? 'paused' : 'resumed'} by ${userId}`,
    );
    return {
      hour: row.hour,
      minute: row.minute,
      isPaused,
      frequency: row.frequency as JobFrequency,
      notifyOnRenewal: row.notifyOnRenewal,
    };
  }

  async cancelBankSchedule(bankId: string, userId: string): Promise<void> {
    await this.bankScheduleRepo.delete({ bankId });
    this.unregisterCron(bankCronName(bankId));
    this.logger.log(
      `[DEPOSIT_RENEWAL] bank ${bankId} schedule cancelled by ${userId}`,
    );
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

  async listRuns(
    filters: DepositRenewalRunFilters = {},
  ): Promise<{ data: any[]; total: number }> {
    const qb = this.runRepo
      .createQueryBuilder('r')
      .leftJoin(BankEntity, 'bank', 'bank.id = r.bankId')
      .addSelect(['bank.id', 'bank.name'])
      .leftJoin(BranchEntity, 'branch', 'branch.id = r.branchId')
      .addSelect(['branch.id', 'branch.name']);

    if (filters.branchId) {
      qb.andWhere('r.branchId = :branchId', { branchId: filters.branchId });
    } else if (filters.bankId) {
      qb.andWhere('r.bankId = :bankId', { bankId: filters.bankId }).andWhere(
        'r.branchId IS NULL',
      );
    } else {
      qb.andWhere('r.bankId IS NULL').andWhere('r.branchId IS NULL');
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
      bank: raw[i]?.bank_id
        ? { id: raw[i].bank_id, name: raw[i].bank_name }
        : null,
      branch: raw[i]?.branch_id
        ? { id: raw[i].branch_id, name: raw[i].branch_name }
        : null,
    }));
    return { data, total };
  }

  async getRun(id: string): Promise<DepositRenewalRunEntity | null> {
    return this.runRepo.findOne({ where: { id } });
  }

  /** Callable directly (manual "Run Now", tests) as well as by the cron
   * handlers above. `scopeBankId` narrows the whole run to one bank; omitted,
   * it's platform-wide. Persists a platform-total row plus one row per bank
   * and one row per branch actually touched, all sharing one runBatchId —
   * same fan-out as InterestCreditingService.run(). */
  async run(
    triggeredBy: 'CRON' | 'MANUAL' = 'CRON',
    triggeredByUserId: string | null = null,
    scopeBankId?: string,
  ): Promise<DepositRenewalRunResult> {
    try {
      const now = new Date();
      const runBatchId = randomUUID();

      // See InterestCreditingService.run() for the same "scope owns its own
      // parameters" rationale.
      const params = scopeBankId
        ? ((await this.getBankSchedule(scopeBankId)) ?? this.resolveParams())
        : ((await this.getPlatformSchedule()) ?? this.resolveParams());

      const platform = zeroTotals();
      const byBank = new Map<string, Totals>();
      const byBranch = new Map<
        string,
        { bankId: string; branchId: string; totals: Totals }
      >();
      const platformErrors: { id: string; message: string }[] = [];
      const bankErrors = new Map<string, { id: string; message: string }[]>();
      const branchErrors = new Map<string, { id: string; message: string }[]>();
      const platformDetails: DepositRenewalRunDetailItem[] = [];
      const bankDetails = new Map<string, DepositRenewalRunDetailItem[]>();
      const branchDetails = new Map<string, DepositRenewalRunDetailItem[]>();

      const bump = (
        bankId: string,
        branchId: string,
        field: keyof Totals,
        delta: number,
      ) => {
        platform[field] = Number((platform[field] + delta).toFixed(2)) as any;
        if (!byBank.has(bankId)) byBank.set(bankId, zeroTotals());
        byBank.get(bankId)![field] = Number(
          (byBank.get(bankId)![field] + delta).toFixed(2),
        ) as any;
        const branchKey = `${bankId}|${branchId}`;
        if (!byBranch.has(branchKey))
          byBranch.set(branchKey, { bankId, branchId, totals: zeroTotals() });
        byBranch.get(branchKey)!.totals[field] = Number(
          (byBranch.get(branchKey)!.totals[field] + delta).toFixed(2),
        ) as any;
      };
      const recordError = (
        bankId: string,
        branchId: string,
        id: string,
        message: string,
      ) => {
        platformErrors.push({ id, message });
        if (!bankErrors.has(bankId)) bankErrors.set(bankId, []);
        bankErrors.get(bankId)!.push({ id, message });
        const branchKey = `${bankId}|${branchId}`;
        if (!branchErrors.has(branchKey)) branchErrors.set(branchKey, []);
        branchErrors.get(branchKey)!.push({ id, message });
      };
      const recordDetail = (
        bankId: string,
        branchId: string,
        item: DepositRenewalRunDetailItem,
      ) => {
        platformDetails.push(item);
        if (!bankDetails.has(bankId)) bankDetails.set(bankId, []);
        bankDetails.get(bankId)!.push(item);
        const branchKey = `${bankId}|${branchId}`;
        if (!branchDetails.has(branchKey)) branchDetails.set(branchKey, []);
        branchDetails.get(branchKey)!.push(item);
      };

      // Only matured, ACTIVE FD/RD accounts are candidates — eligibility
      // (whether this particular one actually auto-renews) is decided per
      // account below via its product's autoRenewalEnabled flag, not by this
      // query, since an account with no productId (pre-dates the product
      // system) has no way to express that opt-in and must be skipped.
      const maturedAccounts = await this.accountRepo.find({
        where: {
          status: AccountStatus.ACTIVE,
          accountType: In(RENEWABLE_DEPOSIT_TYPES),
          maturityDate: LessThanOrEqual(now),
          ...(scopeBankId ? { bankId: scopeBankId } : {}),
        },
        relations: ['customer'],
      });

      for (const account of maturedAccounts) {
        bump(account.bankId, account.branchId, 'maturedAccountsChecked', 1);
        try {
          if (!account.productId) continue;
          const product = await this.productRepo.findOne({
            where: { id: account.productId },
          });
          if (!product || !product.autoRenewalEnabled) continue;

          const newInterestRate = Number(
            (
              Number(account.interestRate ?? 0) +
              Number(product.autoRenewalRateAdjustmentPercent ?? 0)
            ).toFixed(4),
          );
          const newTenureMonths =
            account.tenureMonths ?? product.defaultTenureMonths ?? 12;

          await this.dataSource.transaction(async (manager) => {
            const fresh = await manager.findOne(AccountEntity, {
              where: { id: account.id },
            });
            if (
              !fresh ||
              fresh.status !== AccountStatus.ACTIVE ||
              !fresh.maturityDate ||
              new Date(fresh.maturityDate).getTime() > now.getTime()
            )
              return;

            const result = await renewDeposit(
              manager,
              fresh,
              newInterestRate,
              newTenureMonths,
              null,
            );

            bump(account.bankId, account.branchId, 'accountsRenewed', 1);
            bump(
              account.bankId,
              account.branchId,
              'totalInterestRealized',
              result.interestRealized,
            );
            recordDetail(account.bankId, account.branchId, {
              id: account.id,
              reference: account.accountNumber,
              accountType: account.accountType,
              oldInterestRate: result.oldInterestRate,
              newInterestRate: result.newInterestRate,
              oldMaturityDate: toLocalDateString(result.oldMaturityDate),
              newMaturityDate: toLocalDateString(result.newMaturityDate),
              interestRealized: result.interestRealized,
              balanceAfter: result.balanceAfter,
              customerName: account.customer
                ? `${account.customer.firstName} ${account.customer.lastName}`.trim()
                : null,
            });

            // Transparency to the end customer: this app has no customer-facing
            // login (the "Customer" role on the sign-in page is not yet wired
            // to any auth path — confirmed by direct check of auth.service.ts),
            // so the only real notification channel today is the staff member
            // who originally opened the deposit. Notifying them ensures a human
            // is always aware an automatic renewal happened and can inform the
            // customer directly, rather than the action being silent. Opt-out
            // via notifyOnRenewal (default true — preserves this job's
            // original always-notify behavior for anyone who doesn't touch it).
            if (params.notifyOnRenewal && account.createdBy) {
              await this.notifications.notify(account.createdBy, {
                type: 'DEPOSIT_RENEWED',
                title: 'Deposit auto-renewed',
                message: `${account.accountNumber} matured and was automatically renewed to ${result.newInterestRate}% until ${toLocalDateString(result.newMaturityDate)}.`,
                link: `/branch/accounts/${account.id}`,
              });
            }
          });
        } catch (e: any) {
          recordError(
            account.bankId,
            account.branchId,
            account.id,
            e?.message ?? String(e),
          );
        }
      }

      const rows: Partial<DepositRenewalRunEntity>[] = [
        {
          ...platform,
          bankId: null,
          branchId: null,
          errors: platformErrors,
          details: platformDetails,
        },
        ...Array.from(byBank.entries()).map(([bankId, totals]) => ({
          ...totals,
          bankId,
          branchId: null,
          errors: bankErrors.get(bankId) ?? [],
          details: bankDetails.get(bankId) ?? [],
        })),
        ...Array.from(byBranch.values()).map(
          ({ bankId, branchId, totals }) => ({
            ...totals,
            bankId,
            branchId,
            errors: branchErrors.get(`${bankId}|${branchId}`) ?? [],
            details: branchDetails.get(`${bankId}|${branchId}`) ?? [],
          }),
        ),
      ];
      await this.runRepo.save(
        rows.map((r) =>
          this.runRepo.create({
            ...r,
            runBatchId,
            triggeredBy,
            triggeredByUserId,
          }),
        ),
      );

      return { ...platform, errors: platformErrors };
    } catch (error: any) {
      if (triggeredBy === 'CRON') {
        await this.systemLogging.logError({
          severity: 'CRITICAL',
          category: 'SCHEDULED_JOB',
          message: `Deposit-renewal ${scopeBankId ? 'bank-scoped' : 'platform'} run failed before completing.`,
          error,
          operation: 'Deposit Renewal Job',
          bankId: scopeBankId ?? null,
        });
      }
      throw error;
    }
  }
}
