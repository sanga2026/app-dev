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
import { DataSource, In, Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { AccountEntity, AccountStatus } from './entities/account.entity';
import {
  computeDepositAccrual,
  INTEREST_BEARING_ACCOUNT_TYPES,
} from './deposit-interest.util';
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import {
  realizeDepositInterest,
  realizeLoanAccrual,
} from './interest-realization.util';
import {
  InterestCreditingRunEntity,
  InterestCreditingRunDetailItem,
} from './entities/interest-crediting-run.entity';
import { BankInterestScheduleEntity } from './entities/bank-interest-schedule.entity';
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

// Stored as one JSON value (not two separate keys) so hour/minute/isPaused
// always read/write atomically together — see SettingType.JSON support in
// GlobalSettingsService. Absent key = genuinely never scheduled (no default
// anymore; an L1 admin must explicitly opt in — see onModuleInit()).
const SCHEDULE_SETTING_KEY = 'INTEREST_CREDITING_SCHEDULE';
const PLATFORM_CRON_NAME = 'interest-crediting-platform';
const bankCronName = (bankId: string) => `interest-crediting-bank-${bankId}`;
// Bank-level scheduling specifically is gated by this Feature Access key —
// see controllable-features.constant.ts. The manual per-account apply
// endpoint (accounts.service.ts's applyInterest()) is NOT gated by it on
// purpose — it's the always-available fallback for exactly the banks/
// branches that don't have any automatic schedule running.
// NOT the 'system-jobs' PBAC resource (that's what @RequirePermissions
// gates on the controller routes) — a distinct key so PermissionsGuard's
// automatic exclusion check never fires on this resource. See
// controllable-features.constant.ts for why: this feature needs a partial
// block (create/resume only), and reusing 'system-jobs' here made
// PermissionsGuard 403 the read/pause/cancel routes too.
const FEATURE_KEY = 'bank-job-scheduling';

// The job's full configurable "signature" — every parameter beyond bank
// scope. Defaults here (and on the entity/GlobalSettings side) all match
// what the job's behavior was before these existed, so an already-scheduled
// bank/platform run is unaffected until an admin deliberately edits it.
export interface ScheduleState {
  hour: number;
  minute: number;
  isPaused: boolean;
  frequency: JobFrequency;
  includeDeposits: boolean;
  includeLoans: boolean;
  notifyOnCredit: boolean;
}

interface Totals {
  depositAccountsChecked: number;
  depositAccountsCredited: number;
  totalDepositInterestCredited: number;
  loansChecked: number;
  loansAccrued: number;
  totalLoanInterestAccrued: number;
}
const zeroTotals = (): Totals => ({
  depositAccountsChecked: 0,
  depositAccountsCredited: 0,
  totalDepositInterestCredited: 0,
  loansChecked: 0,
  loansAccrued: 0,
  totalLoanInterestAccrued: 0,
});

export interface InterestCreditingRunResult extends Totals {
  errors: { id: string; message: string }[];
}

export interface InterestCreditingRunFilters {
  limit?: number;
  offset?: number;
  bankId?: string;
  branchId?: string;
  dateFrom?: string;
  dateTo?: string;
}

/**
 * The one place in this app where interest actually gets CREDITED on a
 * schedule rather than only when a human-triggered event (withdrawal,
 * renewal, repayment, or the manual "Calculate & Apply Interest" action on
 * account-detail) happens to touch the account. Everywhere else —
 * account-detail's live preview, closure previews, loan overviews — still
 * computes accrual lazily on read; this job's whole purpose is to make sure
 * that live-computed figure also gets PERSISTED even if nobody ever looks
 * at or transacts on the account.
 *
 * Two independent, opt-in schedule tiers, NEITHER active by default:
 *  - Platform tier (Super Admin) — one schedule covering every bank/branch
 *    not otherwise covered by their own bank-level schedule.
 *  - Bank tier (Bank Admin, gated by the 'system-jobs' Feature Access flag)
 *    — one schedule per bank, covering every branch under it, run scoped to
 *    just that bank via run()'s scopeBankId.
 * Both tiers support pause (stop firing, keep the configured time) and
 * cancel (forget the schedule entirely) — see the per-tier method groups
 * below. If neither tier has an active schedule for a given bank, that
 * bank's accounts simply never get auto-credited — staff use the manual
 * per-account fallback on account-detail instead.
 *
 * Runs daily (not on each product's own frequency) — deliberately. The
 * existing accrual math (computeDepositAccrual/computeAccrual) already
 * computes "how many whole periods have elapsed since last applied," so a
 * WEEKLY/MONTHLY/QUARTERLY account naturally accrues nothing on the 29 days
 * it isn't due, and the correct (possibly multi-period) amount on the day
 * it is — running daily just means a due date is never missed by more than
 * 24h, without needing a separate schedule per frequency.
 */
@Injectable()
export class InterestCreditingService implements OnModuleInit {
  private readonly logger = new Logger(InterestCreditingService.name);

  constructor(
    @InjectRepository(AccountEntity)
    private readonly accountRepo: Repository<AccountEntity>,
    @InjectRepository(LoanApplicationEntity)
    private readonly loanRepo: Repository<LoanApplicationEntity>,
    @InjectRepository(InterestCreditingRunEntity)
    private readonly runRepo: Repository<InterestCreditingRunEntity>,
    @InjectRepository(BankInterestScheduleEntity)
    private readonly bankScheduleRepo: Repository<BankInterestScheduleEntity>,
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
              `[INTEREST_CREDITING_CRON_FAILED] ${getErrorMessage(e)}`,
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
              `[INTEREST_CREDITING_CRON_FAILED] bank=${s.bankId} ${getErrorMessage(e)}`,
            ),
          );
        },
      );
    }
  }

  private async executeCron(scopeBankId?: string) {
    const result = await this.run('CRON', null, scopeBankId);
    this.logger.log(
      `[INTEREST_CREDITING]${scopeBankId ? ` bank=${scopeBankId}` : ' platform'} ` +
        `deposits: ${result.depositAccountsCredited}/${result.depositAccountsChecked} credited ` +
        `(₹${result.totalDepositInterestCredited.toFixed(2)}), loans: ${result.loansAccrued}/${result.loansChecked} accrued ` +
        `(₹${result.totalLoanInterestAccrued.toFixed(2)}), errors: ${result.errors.length}`,
    );
  }

  private validateTime(hour: number, minute: number) {
    if (!Number.isInteger(hour) || hour < 0 || hour > 23)
      throw new BadRequestException('hour must be 0-23.');
    if (!Number.isInteger(minute) || minute < 0 || minute > 59)
      throw new BadRequestException('minute must be 0-59.');
  }

  /** Applies the same "unspecified = keep the job's original default"
   * behavior to every new parameter — a caller that only ever sends
   * {hour, minute} (an older client, or a test) still gets exactly the
   * job's pre-existing behavior instead of an unexpected default flip. */
  private resolveParams(
    input?: Partial<
      Pick<
        ScheduleState,
        'frequency' | 'includeDeposits' | 'includeLoans' | 'notifyOnCredit'
      >
    >,
  ) {
    const frequency = input?.frequency ?? 'DAILY';
    assertValidFrequency(frequency);
    return {
      frequency,
      includeDeposits: input?.includeDeposits ?? true,
      includeLoans: input?.includeLoans ?? true,
      notifyOnCredit: input?.notifyOnCredit ?? false,
    };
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

  /** null = not scheduled at all — no default; an L1 admin must opt in. */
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
    const params = this.resolveParams(raw);
    return { hour, minute, isPaused: !!isPaused, ...params };
  }

  async setPlatformSchedule(
    hour: number,
    minute: number,
    adminId: string,
    params?: Partial<
      Pick<
        ScheduleState,
        'frequency' | 'includeDeposits' | 'includeLoans' | 'notifyOnCredit'
      >
    >,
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
      // type: JSON explicitly — migrates a pre-existing plain-string
      // schedule (this key's old shape, before per-tier pause/cancel) to
      // the current shape in place.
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
            'Platform-wide interest-crediting job schedule and parameters.',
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
            `[INTEREST_CREDITING_CRON_FAILED] ${getErrorMessage(e)}`,
          ),
        );
      },
    );
    this.logger.log(
      `[INTEREST_CREDITING] platform schedule set to ${hour}:${minute} (${resolved.frequency}) by ${adminId}`,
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
              `[INTEREST_CREDITING_CRON_FAILED] ${getErrorMessage(e)}`,
            ),
          );
        },
      );
    this.logger.log(
      `[INTEREST_CREDITING] platform schedule ${isPaused ? 'paused' : 'resumed'} by ${adminId}`,
    );
    return { ...current, isPaused };
  }

  async cancelPlatformSchedule(adminId: string): Promise<void> {
    await this.globalSettings.deleteSetting(SCHEDULE_SETTING_KEY);
    this.unregisterCron(PLATFORM_CRON_NAME);
    this.logger.log(
      `[INTEREST_CREDITING] platform schedule cancelled by ${adminId}`,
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
          includeDeposits: row.includeDeposits,
          includeLoans: row.includeLoans,
          notifyOnCredit: row.notifyOnCredit,
        }
      : null;
  }

  async setBankSchedule(
    bankId: string,
    hour: number,
    minute: number,
    userId: string,
    params?: Partial<
      Pick<
        ScheduleState,
        'frequency' | 'includeDeposits' | 'includeLoans' | 'notifyOnCredit'
      >
    >,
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
      row.includeDeposits = resolved.includeDeposits;
      row.includeLoans = resolved.includeLoans;
      row.notifyOnCredit = resolved.notifyOnCredit;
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
            `[INTEREST_CREDITING_CRON_FAILED] bank=${bankId} ${getErrorMessage(e)}`,
          ),
        );
      },
    );
    this.logger.log(
      `[INTEREST_CREDITING] bank ${bankId} schedule set to ${hour}:${minute} (${resolved.frequency}) by ${userId}`,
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
    if (!isPaused) await this.assertBankFeatureAvailable(bankId); // re-check on resume, never blocks pausing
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
              `[INTEREST_CREDITING_CRON_FAILED] bank=${bankId} ${getErrorMessage(e)}`,
            ),
          );
        },
      );
    this.logger.log(
      `[INTEREST_CREDITING] bank ${bankId} schedule ${isPaused ? 'paused' : 'resumed'} by ${userId}`,
    );
    return {
      hour: row.hour,
      minute: row.minute,
      isPaused,
      frequency: row.frequency as JobFrequency,
      includeDeposits: row.includeDeposits,
      includeLoans: row.includeLoans,
      notifyOnCredit: row.notifyOnCredit,
    };
  }

  async cancelBankSchedule(bankId: string, userId: string): Promise<void> {
    await this.bankScheduleRepo.delete({ bankId });
    this.unregisterCron(bankCronName(bankId));
    this.logger.log(
      `[INTEREST_CREDITING] bank ${bankId} schedule cancelled by ${userId}`,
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

  /** Recent runs, most recent first, paginated and optionally filtered to a
   * bank or branch — backs the System Jobs monitoring page. With no
   * bank/branch filter, returns the platform-total row per run (not every
   * branch's row), matching how the page reads by default; narrowing to a
   * bank or branch switches to that tier's own rows instead. */
  async listRuns(
    filters: InterestCreditingRunFilters = {},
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

  /** Callable directly (manual trigger endpoint, tests) as well as by the
   * cron handlers above — a schedule tick is just one caller of this.
   * `scopeBankId` narrows the whole run to one bank (a bank-tier schedule or
   * a Bank Admin's manual "Run Now"); omitted, it's platform-wide (Super
   * Admin's schedule/manual run). Always persists a platform-total row PLUS
   * one row per bank and one row per branch actually touched, all sharing
   * one runBatchId — for a bank-scoped run that's just naturally one bank
   * and its own branches, same persistence path as an unscoped run. */
  async run(
    triggeredBy: 'CRON' | 'MANUAL' = 'CRON',
    triggeredByUserId: string | null = null,
    scopeBankId?: string,
  ): Promise<InterestCreditingRunResult> {
    try {
      const now = new Date();
      const runBatchId = randomUUID();
      const platformErrors: { id: string; message: string }[] = [];

      // The scope actually triggering this run owns which parameters apply —
      // a bank-scoped run (its own schedule, or a Bank Admin's manual "Run
      // Now") reads that bank's own row; an unscoped run reads the platform
      // schedule. A manual run against a scope with no saved schedule at all
      // just gets the job's original hardcoded defaults (resolveParams()).
      const params = scopeBankId
        ? ((await this.getBankSchedule(scopeBankId)) ?? this.resolveParams())
        : ((await this.getPlatformSchedule()) ?? this.resolveParams());

      const platform = zeroTotals();
      const byBank = new Map<string, Totals>();
      const byBranch = new Map<
        string,
        { bankId: string; branchId: string; totals: Totals }
      >();
      const bankErrors = new Map<string, { id: string; message: string }[]>();
      const branchErrors = new Map<string, { id: string; message: string }[]>();
      const platformDetails: InterestCreditingRunDetailItem[] = [];
      const bankDetails = new Map<string, InterestCreditingRunDetailItem[]>();
      const branchDetails = new Map<string, InterestCreditingRunDetailItem[]>();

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
        item: InterestCreditingRunDetailItem,
      ) => {
        platformDetails.push(item);
        if (!bankDetails.has(bankId)) bankDetails.set(bankId, []);
        bankDetails.get(bankId)!.push(item);
        const branchKey = `${bankId}|${branchId}`;
        if (!branchDetails.has(branchKey)) branchDetails.set(branchKey, []);
        branchDetails.get(branchKey)!.push(item);
      };

      // ── Deposits: real CREDIT transaction, same as any human-triggered realize ──
      const depositAccounts = params.includeDeposits
        ? await this.accountRepo.find({
            where: {
              status: AccountStatus.ACTIVE,
              accountType: In(INTEREST_BEARING_ACCOUNT_TYPES),
              ...(scopeBankId ? { bankId: scopeBankId } : {}),
            },
            relations: ['customer'],
          })
        : [];
      for (const account of depositAccounts) {
        bump(account.bankId, account.branchId, 'depositAccountsChecked', 1);
        try {
          // Cheap pre-check on the already-loaded row to skip opening a
          // transaction for the (usual) case nothing's due today — the
          // authoritative calculation still happens inside the transaction,
          // against a freshly-reloaded row, via realizeDepositInterest() (the
          // same function AccountsService's human-triggered paths use — see
          // interest-realization.util.ts).
          if (computeDepositAccrual(account, now).accruedInterest <= 0)
            continue;

          await this.dataSource.transaction(async (manager) => {
            const fresh = await manager.findOne(AccountEntity, {
              where: { id: account.id },
            });
            if (!fresh || fresh.status !== AccountStatus.ACTIVE) return;
            const credited = await realizeDepositInterest(
              manager,
              fresh,
              null,
              'Interest credited (automatic)',
              now,
            );
            if (credited <= 0) return;

            bump(
              account.bankId,
              account.branchId,
              'depositAccountsCredited',
              1,
            );
            bump(
              account.bankId,
              account.branchId,
              'totalDepositInterestCredited',
              credited,
            );
            recordDetail(account.bankId, account.branchId, {
              type: 'DEPOSIT',
              id: account.id,
              reference: account.accountNumber,
              accountType: account.accountType,
              interestRate:
                account.interestRate != null
                  ? Number(account.interestRate)
                  : null,
              interestFrequency: account.interestPayoutFreq ?? null,
              balanceAfter: Number(fresh.currentBalance),
              amount: credited,
              customerName: account.customer
                ? `${account.customer.firstName} ${account.customer.lastName}`.trim()
                : null,
            });

            if (params.notifyOnCredit && account.createdBy) {
              await this.notifications.notify(account.createdBy, {
                type: 'INTEREST_CREDITED',
                title: 'Interest credited',
                message: `₹${credited.toFixed(2)} interest credited to ${account.accountNumber}.`,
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

      // ── Loans: interestOutstanding kept current — no transaction posted.
      // This is debt owed, not money moving; the customer hasn't paid
      // anything yet, so nothing is "credited". ──
      const disbursedLoans = params.includeLoans
        ? await this.loanRepo.find({
            where: {
              status: 'DISBURSED' as any,
              ...(scopeBankId ? { bankId: scopeBankId } : {}),
            },
            relations: ['customer'],
          })
        : [];
      for (const loan of disbursedLoans) {
        bump(loan.bankId, loan.branchId, 'loansChecked', 1);
        if (loan.principalOutstanding == null) continue; // legacy/un-backfilled loan — no accrual anchor
        try {
          await this.dataSource.transaction(async (manager) => {
            const fresh = await manager.findOne(LoanApplicationEntity, {
              where: { id: loan.id },
            });
            if (!fresh || fresh.status !== 'DISBURSED') return;
            // Same function AccountsService.applyInterest() uses for the
            // manual fallback — see interest-realization.util.ts.
            const result = await realizeLoanAccrual(manager, fresh, null, now);
            if (result.amountApplied <= 0) return;

            bump(loan.bankId, loan.branchId, 'loansAccrued', 1);
            bump(
              loan.bankId,
              loan.branchId,
              'totalLoanInterestAccrued',
              result.amountApplied,
            );
            recordDetail(loan.bankId, loan.branchId, {
              type: 'LOAN',
              id: loan.id,
              reference: loan.loanNumber ?? loan.id,
              interestRate:
                loan.interestRate != null ? Number(loan.interestRate) : null,
              interestFrequency: result.interestAccrualFrequency,
              balanceAfter: result.newInterestOutstanding,
              amount: result.amountApplied,
              customerName: loan.customer
                ? `${loan.customer.firstName} ${loan.customer.lastName}`.trim()
                : null,
            });
          });
        } catch (e: any) {
          recordError(
            loan.bankId,
            loan.branchId,
            loan.id,
            e?.message ?? String(e),
          );
        }
      }

      const rows: Partial<InterestCreditingRunEntity>[] = [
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
      // This is a whole-run catastrophic failure (a query/persist step
      // outside the per-account/per-loan try/catches above threw) — distinct
      // from the errors[] array those already collect per skipped account.
      // The CRON path has no HTTP request/response cycle for the global
      // exception filter to observe, so it's logged directly here; the
      // MANUAL ("Run Now") path re-throws too so the caller still gets a
      // real error response (the filter logs a plainer version of the same
      // failure for that path — acceptable, it's not the common case).
      if (triggeredBy === 'CRON') {
        await this.systemLogging.logError({
          severity: 'CRITICAL',
          category: 'SCHEDULED_JOB',
          message: `Interest-crediting ${scopeBankId ? 'bank-scoped' : 'platform'} run failed before completing.`,
          error,
          operation: 'Interest Crediting Job',
          bankId: scopeBankId ?? null,
        });
      }
      throw error;
    }
  }

  /** Single run's full detail (one row, whichever tier the caller is
   * entitled to see) — backs the System Jobs "view details" drill-down. */
  async getRun(id: string): Promise<InterestCreditingRunEntity | null> {
    return this.runRepo.findOne({ where: { id } });
  }
}
