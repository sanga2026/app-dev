import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { alertDate } from '../notifications/alert-values';
import {
  CodedForbiddenException,
  CodedBadRequestException,
} from '../../common/utils/coded-exception.util';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, LessThanOrEqual, Repository } from 'typeorm';
import { runAsPlatform } from '../../common/tenant/run-as-platform.util';
import { randomUUID } from 'crypto';
import { AccountEntity, AccountStatus } from './entities/account.entity';
import { AccountProductEntity } from '../account-products/entities/account-product.entity';
import { renewDeposit, toLocalDateString } from './interest-realization.util';
import { RENEWABLE_DEPOSIT_TYPES } from './deposit-interest.util';
import {
  DepositRenewalRunEntity,
  DepositRenewalRunDetailItem,
} from './entities/deposit-renewal-run.entity';
import { BranchDepositRenewalScheduleEntity } from './entities/branch-deposit-renewal-schedule.entity';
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
import { BankingMessagesService } from '../message-templates/banking-messages.service';

const branchCronName = (branchId: string) => `deposit-renewal-branch-${branchId}`;
/** Default time a new branch's renewal job runs: daily at 02:00. */
export const DEFAULT_RENEWAL_SCHEDULE = { hour: 2, minute: 0 };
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
  // `id` is a human-readable accountNumber, never the raw database UUID —
  // the System Jobs admin page shows this directly to a viewer with no way
  // to look up what a UUID means.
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
 * file's doc comment for the full rationale): Platform tier (Platform Owner,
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
    @InjectRepository(BranchDepositRenewalScheduleEntity)
    private readonly branchScheduleRepo: Repository<BranchDepositRenewalScheduleEntity>,
    private readonly dataSource: DataSource,
    private readonly schedulerRegistry: SchedulerRegistry,
    private readonly featureAccess: FeatureAccessService,
    private readonly systemLogging: SystemLoggingService,
    private readonly bankingMessages: BankingMessagesService,
    private readonly notifications: NotificationsService,
  ) {}

  async onModuleInit() {
    // Tier B table — read with platform scope at boot. One cron per branch.
    const schedules = await runAsPlatform(this.dataSource, () =>
      this.branchScheduleRepo.find({ where: { isPaused: false } }),
    );
    for (const s of schedules) this.registerBranchCron(s.bankId, s.branchId, s.frequency as JobFrequency, s.hour, s.minute);
  }

  /** Scheduled runs that fall due together are run one after another. */
  private cronQueue: Promise<void> = Promise.resolve();

  private registerBranchCron(bankId: string, branchId: string, frequency: JobFrequency, hour: number, minute: number) {
    this.registerCron(branchCronName(branchId), frequency, hour, minute, () => {
      // One branch at a time: hundreds of branches share the default time,
      // and running them together would swamp the database.
      this.cronQueue = this.cronQueue.then(() => this.executeCron(bankId, branchId)).catch((e: unknown) =>
        this.logger.error(`[DEPOSIT_RENEWAL_CRON_FAILED] branch=${branchId} ${getErrorMessage(e)}`),
      );
    });
  }

  private async executeCron(scopeBankId: string, scopeBranchId: string) {
    const result = await this.run('CRON', null, scopeBankId, scopeBranchId);
    this.logger.log(
      `[DEPOSIT_RENEWAL] branch=${scopeBranchId} ` +
        `renewed: ${result.accountsRenewed}/${result.maturedAccountsChecked} ` +
        `(₹${result.totalInterestRealized.toFixed(2)} interest realized), errors: ${result.errors.length}`,
    );
  }

  private validateTime(hour: number, minute: number) {
    if (!Number.isInteger(hour) || hour < 0 || hour > 23)
      throw new CodedBadRequestException('BILLING.HOUR_INVALID', 'hour must be 0-23.');
    if (!Number.isInteger(minute) || minute < 0 || minute > 59)
      throw new CodedBadRequestException('BILLING.MINUTE_INVALID', 'minute must be 0-59.');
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
      throw new CodedForbiddenException(
        'SYSTEM_JOBS.BANK_SCHEDULING_DISABLED',
        'Bank-level job scheduling has been disabled for your institution by the platform.',
      );
    }
  }

  // ───────────────── Bank-tier schedule (Bank Admin, Feature-Access-gated) ─────────────────
  // Platform-wide scheduling was removed — see InterestCreditingService's
  // identical removal for the full rationale; deposit renewal is exclusively
  // each bank's own concern now.

  private toState(row: BranchDepositRenewalScheduleEntity): ScheduleState {
    return {
      hour: row.hour,
      minute: row.minute,
      isPaused: row.isPaused,
      frequency: row.frequency as JobFrequency,
      notifyOnRenewal: row.notifyOnRenewal,
    };
  }

  async getBranchSchedule(branchId: string): Promise<ScheduleState | null> {
    const row = await this.branchScheduleRepo.findOne({ where: { branchId } });
    return row ? this.toState(row) : null;
  }

  async listBankSchedules(bankId: string): Promise<(ScheduleState & { branchId: string })[]> {
    const rows = await this.branchScheduleRepo.find({ where: { bankId } });
    return rows.map((r) => ({ branchId: r.branchId, ...this.toState(r) }));
  }

  /** A new branch gets the job on by default (daily 02:00). No-op if it has one. */
  async ensureBranchDefault(bankId: string, branchId: string, userId: string | null = null): Promise<void> {
    const exists = await this.branchScheduleRepo.findOne({ where: { branchId } });
    if (exists) return;
    const row = this.branchScheduleRepo.create({
      bankId, branchId, ...DEFAULT_RENEWAL_SCHEDULE, isPaused: false,
      ...this.resolveParams(), createdBy: userId, updatedBy: userId,
    });
    await this.branchScheduleRepo.save(row);
    this.registerBranchCron(bankId, branchId, row.frequency as JobFrequency, row.hour, row.minute);
  }

  async setBranchSchedule(
    bankId: string,
    branchId: string,
    hour: number,
    minute: number,
    userId: string,
    params?: Partial<Pick<ScheduleState, 'frequency' | 'notifyOnRenewal'>>,
  ): Promise<ScheduleState> {
    this.validateTime(hour, minute);
    const resolved = this.resolveParams(params);
    await this.assertBankFeatureAvailable(bankId);
    let row = await this.branchScheduleRepo.findOne({ where: { branchId } });
    if (row) Object.assign(row, { hour, minute, isPaused: false, updatedBy: userId, ...resolved });
    else row = this.branchScheduleRepo.create({ bankId, branchId, hour, minute, isPaused: false, createdBy: userId, updatedBy: userId, ...resolved });
    await this.branchScheduleRepo.save(row);
    this.registerBranchCron(bankId, branchId, resolved.frequency, hour, minute);
    this.logger.log(`[DEPOSIT_RENEWAL] branch ${branchId} schedule set to ${hour}:${minute} (${resolved.frequency}) by ${userId}`);
    return { hour, minute, isPaused: false, ...resolved };
  }

  async setBranchPaused(bankId: string, branchId: string, isPaused: boolean, userId: string): Promise<ScheduleState> {
    const row = await this.branchScheduleRepo.findOne({ where: { branchId } });
    if (!row)
      throw new CodedBadRequestException(
        'SYSTEM_JOBS.NO_BANK_SCHEDULE_TO_PAUSE',
        'No schedule exists for this branch to pause/resume — schedule one first.',
      );
    if (!isPaused) await this.assertBankFeatureAvailable(bankId);
    row.isPaused = isPaused;
    row.updatedBy = userId;
    await this.branchScheduleRepo.save(row);
    if (isPaused) this.unregisterCron(branchCronName(branchId));
    else this.registerBranchCron(bankId, branchId, row.frequency as JobFrequency, row.hour, row.minute);
    this.logger.log(`[DEPOSIT_RENEWAL] branch ${branchId} schedule ${isPaused ? 'paused' : 'resumed'} by ${userId}`);
    return this.toState(row);
  }

  async cancelBranchSchedule(branchId: string, userId: string): Promise<void> {
    await this.branchScheduleRepo.delete({ branchId });
    this.unregisterCron(branchCronName(branchId));
    this.logger.log(`[DEPOSIT_RENEWAL] branch ${branchId} schedule cancelled by ${userId}`);
  }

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
    scopeBranchId?: string,
  ): Promise<DepositRenewalRunResult> {
    try {
      const now = new Date();
      const runBatchId = randomUUID();

      // See InterestCreditingService.run() for the same "scope owns its own
      // parameters" rationale.
      // getBankSchedule() reads a Tier B table — when this run() is
      // CRON-triggered there's no ambient request transaction, so wrap
      // explicitly (a no-op join if one's already active).
      const params = scopeBankId && scopeBranchId
        ? ((await runAsPlatform(
            this.dataSource,
            () => this.getBranchSchedule(scopeBranchId),
            scopeBankId,
          )) ?? this.resolveParams())
        : this.resolveParams();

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
        raw: DepositRenewalRunDetailItem,
      ) => {
        // Bank and branch on each line, so Run details can open the account.
        const item = { ...raw, bankId, branchId } as DepositRenewalRunDetailItem;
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
      // Tier A — accounts grants no platform_scope escape under RLS, so a
      // genuine platform-wide read has to be a loop of per-bank reads with
      // app.current_bank_id set to each bank in turn. banks is Tier D (no
      // RLS), so this lookup is always safe.
      const bankIds = scopeBankId
        ? [scopeBankId]
        : (
            await this.dataSource.getRepository(BankEntity).find({
              select: ['id'],
            })
          ).map((b) => b.id);
      const maturedAccounts: AccountEntity[] = [];
      for (const id of bankIds) {
        maturedAccounts.push(
          ...(await runAsPlatform(
            this.dataSource,
            () =>
              this.accountRepo.find({
                where: {
                  status: AccountStatus.ACTIVE,
                  accountType: In(RENEWABLE_DEPOSIT_TYPES),
                  maturityDate: LessThanOrEqual(now),
                  bankId: id,
                  ...(scopeBranchId ? { branchId: scopeBranchId } : {}),
                },
                relations: ['customer'],
              }),
            id,
          )),
        );
      }

      for (const account of maturedAccounts) {
        bump(account.bankId, account.branchId, 'maturedAccountsChecked', 1);
        try {
          if (!account.productId) continue;
          const productId = account.productId;
          // account_products is Tier C — a platform-owned/shared template
          // row is only visible with app.platform_scope set.
          const product = await runAsPlatform(
            this.dataSource,
            () =>
              this.productRepo.findOne({
                where: { id: productId },
              }),
            account.bankId,
          );
          if (!product || !product.autoRenewalEnabled) continue;

          const newInterestRate = Number(
            (
              Number(account.interestRate ?? 0) +
              Number(product.autoRenewalRateAdjustmentPercent ?? 0)
            ).toFixed(4),
          );
          const newTenureMonths =
            account.tenureMonths ?? product.defaultTenureMonths ?? 12;

          await runAsPlatform(this.dataSource, async () => {
            const manager = this.dataSource.manager;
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
            // The member is told directly (Messages page: "Deposit renewed").
            this.bankingMessages.depositRenewed(account.bankId, account.id);
            if (params.notifyOnRenewal && account.createdBy) {
              await this.notifications.notify(account.createdBy, {
                type: 'DEPOSIT_RENEWED',
                title: 'Deposit auto-renewed',
                message: `${account.accountNumber} matured and was automatically renewed to ${result.newInterestRate}% until ${toLocalDateString(result.newMaturityDate)}.`,
                link: `/branch/accounts/${account.id}`,
                alert: 'INAPP_DEPOSIT_AUTO_RENEWED',
                values: { 'alert.account': account.accountNumber, 'alert.rate': `${result.newInterestRate}%`, 'alert.date': alertDate(result.newMaturityDate) },
              });
            }
          }, account.bankId);
        } catch (e: any) {
          recordError(
            account.bankId,
            account.branchId,
            account.accountNumber,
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
      // A branch's own run records only that branch's row, and always one
      // row (even when nothing was due) so its history lists every run.
      const saveRows: Partial<DepositRenewalRunEntity>[] = scopeBranchId
        ? [{
            ...(byBranch.get(`${scopeBankId}|${scopeBranchId}`)?.totals ?? zeroTotals()),
            bankId: scopeBankId ?? null,
            branchId: scopeBranchId,
            errors: branchErrors.get(`${scopeBankId}|${scopeBranchId}`) ?? [],
            details: branchDetails.get(`${scopeBankId}|${scopeBranchId}`) ?? [],
          }]
        : rows;
      // Tier C, and the row set always mixes a bankId:null platform-total
      // row with per-bank/per-branch rows — needs platform_scope='on' for
      // the null-bankId row's WITH CHECK to pass.
      await runAsPlatform(this.dataSource, () =>
        this.runRepo.save(
          saveRows.map((r) =>
            this.runRepo.create({
              ...r,
              runBatchId,
              triggeredBy,
              triggeredByUserId,
            }),
          ),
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
