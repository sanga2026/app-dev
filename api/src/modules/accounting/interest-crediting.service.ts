import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { alertMoney } from '../notifications/alert-values';
import {
  CodedForbiddenException,
  CodedBadRequestException,
} from '../../common/utils/coded-exception.util';
import { SchedulerRegistry } from '@nestjs/schedule';
import { LedgerPostingService } from '../general-ledger/ledger-posting.service';
import { CronJob } from 'cron';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { runAsPlatform } from '../../common/tenant/run-as-platform.util';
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
import { BranchInterestScheduleEntity } from './entities/branch-interest-schedule.entity';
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

const branchCronName = (branchId: string) => `interest-crediting-branch-${branchId}`;
/** Default time a new branch's interest job runs: daily at 01:00. */
export const DEFAULT_INTEREST_SCHEDULE = { hour: 1, minute: 0 };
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
  // `id` is a human-readable business reference (accountNumber/loanNumber),
  // never the raw database UUID — the System Jobs admin page shows this
  // directly to a viewer with no way to look up what a UUID means.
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
 *  - Platform tier (Platform Owner) — one schedule covering every bank/branch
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
/** "Dec 2026" — the month interest was credited for the member's message. */
function periodLabel(d: Date): string {
  return d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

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
    @InjectRepository(BranchInterestScheduleEntity)
    private readonly branchScheduleRepo: Repository<BranchInterestScheduleEntity>,
    private readonly dataSource: DataSource,
    private readonly schedulerRegistry: SchedulerRegistry,
    private readonly ledger: LedgerPostingService,
    private readonly featureAccess: FeatureAccessService,
    private readonly systemLogging: SystemLoggingService,
    private readonly bankingMessages: BankingMessagesService,
    private readonly notifications: NotificationsService,
  ) {}

  async onModuleInit() {
    // Tier B table — an unscoped boot-time read sees nothing under RLS, so
    // read it with platform scope. One cron per branch (jobs are per branch).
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
        this.logger.error(`[INTEREST_CREDITING_CRON_FAILED] branch=${branchId} ${getErrorMessage(e)}`),
      );
    });
  }

  private async executeCron(scopeBankId: string, scopeBranchId: string) {
    const result = await this.run('CRON', null, scopeBankId, scopeBranchId);
    this.logger.log(
      `[INTEREST_CREDITING] branch=${scopeBranchId} ` +
        `deposits: ${result.depositAccountsCredited}/${result.depositAccountsChecked} credited ` +
        `(₹${result.totalDepositInterestCredited.toFixed(2)}), loans: ${result.loansAccrued}/${result.loansChecked} accrued ` +
        `(₹${result.totalLoanInterestAccrued.toFixed(2)}), errors: ${result.errors.length}`,
    );
  }

  private validateTime(hour: number, minute: number) {
    if (!Number.isInteger(hour) || hour < 0 || hour > 23)
      throw new CodedBadRequestException('BILLING.HOUR_INVALID', 'hour must be 0-23.');
    if (!Number.isInteger(minute) || minute < 0 || minute > 59)
      throw new CodedBadRequestException('BILLING.MINUTE_INVALID', 'minute must be 0-59.');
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
      throw new CodedForbiddenException(
        'SYSTEM_JOBS.BANK_SCHEDULING_DISABLED',
        'Bank-level job scheduling has been disabled for your institution by the platform.',
      );
    }
  }

  // ───────────────── Bank-tier schedule (Bank Admin, Feature-Access-gated) ─────────────────
  // Platform-wide scheduling (an L1 admin's own "covers every bank" job) was
  // removed — interest crediting is exclusively each bank's own concern now,
  // never something the platform runs on a tenant's behalf. run()'s
  // scopeBankId parameter stays optional at the type level (deliberately not
  // refactored to required — see run()'s own doc comment) since nothing
  // calls it unscoped anymore with the platform route gone; narrowing that
  // 900-line financial-calculation core wasn't worth the added risk for a
  // branch that's already unreachable in practice.

  /**
   * "Is automatic interest posting actually working for this bank?" — the
   * bank-level half of the answer, meant for BRANCH staff, not admins.
   *
   * The problem it solves: an account's displayed interest is computed live
   * on every read, so it looks right whether or not the crediting job ever
   * ran. Only the PERSISTED figure — the one the ledger, the GL and every
   * report read — falls behind. Staff had no way to notice that short of
   * clicking Calculate & Apply Interest on each account and comparing the
   * numbers by eye, which nobody does routinely.
   *
   * Pairs with the per-account `unpostedInterest` (see
   * AccountsService.attachDisplayExtras): that says THIS account has
   * un-posted interest, this says WHY — never scheduled, paused, or
   * scheduled but the last run is older than the cadence implies.
   *
   * Deliberately narrow and read-only. It exposes whether posting is on and
   * when it last ran, not the schedule's configuration, because it is gated
   * on `accounting:read` (which branch staff hold) rather than the
   * `system-jobs:read` the real schedule endpoints require.
   */
  async getPostingHealth(bankId: string, branchId?: string | null): Promise<{
    scheduleState: 'ACTIVE' | 'PAUSED' | 'NOT_SCHEDULED';
    frequency: string | null;
    lastRunAt: Date | null;
    lastRunTriggeredBy: 'CRON' | 'MANUAL' | null;
    includeDeposits: boolean;
    includeLoans: boolean;
  }> {
    // A branch user asks about their own branch's job; a bank user gets the
    // first branch's (every branch is scheduled by default).
    const schedule = branchId
      ? await this.getBranchSchedule(branchId)
      : await this.branchScheduleRepo.findOne({ where: { bankId }, order: { isPaused: 'ASC' } })
          .then((r) => (r ? this.toState(r) : null));
    // The bank-tier row, not the platform total and not a branch row — run()
    // writes all three per execution sharing a runBatchId (see
    // InterestCreditingRunEntity's own doc comment), and only the bank tier
    // answers "did MY bank get processed".
    const lastRun = await this.runRepo.findOne({
      where: branchId ? { bankId, branchId } : { bankId, branchId: IsNull() },
      order: { runAt: 'DESC' },
    });
    return {
      scheduleState: !schedule
        ? 'NOT_SCHEDULED'
        : schedule.isPaused
          ? 'PAUSED'
          : 'ACTIVE',
      frequency: schedule?.frequency ?? null,
      lastRunAt: lastRun?.runAt ?? null,
      lastRunTriggeredBy: lastRun?.triggeredBy ?? null,
      includeDeposits: schedule?.includeDeposits ?? false,
      includeLoans: schedule?.includeLoans ?? false,
    };
  }

  private toState(row: BranchInterestScheduleEntity): ScheduleState {
    return {
      hour: row.hour,
      minute: row.minute,
      isPaused: row.isPaused,
      frequency: row.frequency as JobFrequency,
      includeDeposits: row.includeDeposits,
      includeLoans: row.includeLoans,
      notifyOnCredit: row.notifyOnCredit,
    };
  }

  async getBranchSchedule(branchId: string): Promise<ScheduleState | null> {
    const row = await this.branchScheduleRepo.findOne({ where: { branchId } });
    return row ? this.toState(row) : null;
  }

  /** Every branch's schedule in a bank, for the bank admin's read-only view. */
  async listBankSchedules(bankId: string): Promise<(ScheduleState & { branchId: string })[]> {
    const rows = await this.branchScheduleRepo.find({ where: { bankId } });
    return rows.map((r) => ({ branchId: r.branchId, ...this.toState(r) }));
  }

  /**
   * A new branch gets the job on by default (daily 01:00, deposits and
   * loans). Does nothing if the branch already has a schedule.
   */
  async ensureBranchDefault(bankId: string, branchId: string, userId: string | null = null): Promise<void> {
    const exists = await this.branchScheduleRepo.findOne({ where: { branchId } });
    if (exists) return;
    const row = this.branchScheduleRepo.create({
      bankId, branchId, ...DEFAULT_INTEREST_SCHEDULE, isPaused: false,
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
    params?: Partial<Pick<ScheduleState, 'frequency' | 'includeDeposits' | 'includeLoans' | 'notifyOnCredit'>>,
  ): Promise<ScheduleState> {
    this.validateTime(hour, minute);
    const resolved = this.resolveParams(params);
    await this.assertBankFeatureAvailable(bankId);
    let row = await this.branchScheduleRepo.findOne({ where: { branchId } });
    if (row) {
      Object.assign(row, { hour, minute, isPaused: false, updatedBy: userId, ...resolved });
    } else {
      row = this.branchScheduleRepo.create({ bankId, branchId, hour, minute, isPaused: false, createdBy: userId, updatedBy: userId, ...resolved });
    }
    await this.branchScheduleRepo.save(row);
    this.registerBranchCron(bankId, branchId, resolved.frequency, hour, minute);
    this.logger.log(`[INTEREST_CREDITING] branch ${branchId} schedule set to ${hour}:${minute} (${resolved.frequency}) by ${userId}`);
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
    this.logger.log(`[INTEREST_CREDITING] branch ${branchId} schedule ${isPaused ? 'paused' : 'resumed'} by ${userId}`);
    return this.toState(row);
  }

  async cancelBranchSchedule(branchId: string, userId: string): Promise<void> {
    await this.branchScheduleRepo.delete({ branchId });
    this.unregisterCron(branchCronName(branchId));
    this.logger.log(`[INTEREST_CREDITING] branch ${branchId} schedule cancelled by ${userId}`);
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
    scopeBranchId?: string,
  ): Promise<InterestCreditingRunResult> {
    try {
      const now = new Date();
      const runBatchId = randomUUID();
      const platformErrors: { id: string; message: string }[] = [];

      // The scope actually triggering this run owns which parameters apply —
      // a bank-scoped run (its own schedule, or a Bank Admin's manual "Run
      // Now") reads that bank's own row; a scopeless call (no caller reaches
      // this anymore — platform-wide scheduling was removed) falls back to
      // the job's original hardcoded defaults (resolveParams()).
      // getBankSchedule() reads a Tier B table — when this run() is
      // CRON-triggered there's no ambient request transaction to have set
      // app.platform_scope, so wrap explicitly (a no-op join if one's
      // already active, e.g. the MANUAL/HTTP path).
      const params = scopeBankId && scopeBranchId
        ? ((await runAsPlatform(
            this.dataSource,
            () => this.getBranchSchedule(scopeBranchId),
            scopeBankId,
          )) ?? this.resolveParams())
        : this.resolveParams();
      // A branch's run touches only that branch's accounts and loans.
      const branchWhere = scopeBranchId ? { branchId: scopeBranchId } : {};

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
        raw: InterestCreditingRunDetailItem,
      ) => {
        // Bank and branch on each line, so Run details can open the account.
        const item = { ...raw, bankId, branchId } as InterestCreditingRunDetailItem;
        platformDetails.push(item);
        if (!bankDetails.has(bankId)) bankDetails.set(bankId, []);
        bankDetails.get(bankId)!.push(item);
        const branchKey = `${bankId}|${branchId}`;
        if (!branchDetails.has(branchKey)) branchDetails.set(branchKey, []);
        branchDetails.get(branchKey)!.push(item);
      };

      // Tier A tables (accounts, loan_applications) grant no platform_scope
      // escape at all under RLS — a genuine platform-wide read has to be a
      // loop of per-bank reads, each with app.current_bank_id set to that
      // bank, not one unscoped query. banks itself is Tier D (no RLS), so
      // this lookup is always safe.
      const bankIds = scopeBankId
        ? [scopeBankId]
        : (
            await this.dataSource.getRepository(BankEntity).find({
              select: ['id'],
            })
          ).map((b) => b.id);
      const fetchAcrossBanks = async <T>(
        fetch: (bankId: string) => Promise<T[]>,
      ): Promise<T[]> => {
        const out: T[] = [];
        for (const id of bankIds) {
          out.push(...(await runAsPlatform(this.dataSource, () => fetch(id), id)));
        }
        return out;
      };

      // ── Deposits: real CREDIT transaction, same as any human-triggered realize ──
      const depositAccounts = params.includeDeposits
        ? await fetchAcrossBanks((bankId) =>
            this.accountRepo.find({
              where: {
                status: AccountStatus.ACTIVE,
                accountType: In(INTEREST_BEARING_ACCOUNT_TYPES),
                bankId,
                ...branchWhere,
              },
              relations: ['customer'],
            }),
          )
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

          await runAsPlatform(this.dataSource, async () => {
            const manager = this.dataSource.manager;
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
            const txn: { reference: string | null }[] = await manager.query(
              `SELECT reference FROM transactions WHERE "accountId" = $1 ORDER BY "createdAt" DESC LIMIT 1`, [account.id]).catch(() => []);
            recordDetail(account.bankId, account.branchId, {
              type: 'DEPOSIT',
              id: account.id,
              accountId: account.id,
              txnReference: txn?.[0]?.reference ?? null,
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

            // The society's cost of holding this deposit. Every rupee of
            // interest credited to a member has always been real expenditure;
            // it simply had no expense head to land in.
            await this.ledger.onDepositInterest(
              {
                bankId: account.bankId,
                branchId: account.branchId ?? null,
                accountId: account.id,
                accountType: account.accountType,
                accountNumber: account.accountNumber,
                customerName: account.customer
                  ? `${account.customer.firstName} ${account.customer.lastName}`.trim()
                  : null,
                amount: credited,
              },
              manager,
            );

            // The member is told directly (Messages page: "Interest credited").
            this.bankingMessages.interestCredited(account.bankId, account.id, credited, periodLabel(new Date()));
            if (params.notifyOnCredit && account.createdBy) {
              await this.notifications.notify(account.createdBy, {
                type: 'INTEREST_CREDITED',
                title: 'Interest credited',
                message: `₹${credited.toFixed(2)} interest credited to ${account.accountNumber}.`,
                link: `/branch/accounts/${account.id}`,
                alert: 'INAPP_INTEREST_CREDITED',
                values: { 'alert.account': account.accountNumber, 'alert.amount': alertMoney(credited) },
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

      // ── Loans: interestOutstanding kept current — no transaction posted.
      // This is debt owed, not money moving; the customer hasn't paid
      // anything yet, so nothing is "credited". ──
      const disbursedLoans = params.includeLoans
        ? await fetchAcrossBanks((bankId) =>
            this.loanRepo.find({
              where: { status: 'DISBURSED' as any, bankId, ...branchWhere },
              relations: ['customer'],
            }),
          )
        : [];
      for (const loan of disbursedLoans) {
        bump(loan.bankId, loan.branchId, 'loansChecked', 1);
        if (loan.principalOutstanding == null) continue; // legacy/un-backfilled loan — no accrual anchor
        try {
          await runAsPlatform(this.dataSource, async () => {
            const manager = this.dataSource.manager;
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
              loanId: loan.id,
              accountId: fresh.loanAccountId ?? null,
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

            // Income recognised when EARNED, not when collected: the society
            // holds a receivable the moment the period elapses. The later
            // repayment clears that receivable rather than booking the income
            // twice — which is why onLoanRepayment credits the income head
            // only for what it actually collects. A society keeping cash-basis
            // books would want this one hook disabled, not reinterpreted.
            await this.ledger.onLoanInterestAccrual(
              {
                bankId: loan.bankId,
                branchId: loan.branchId ?? null,
                loanId: loan.id,
                loanNumber: loan.loanNumber ?? null,
                borrowerName: loan.customer
                  ? `${loan.customer.firstName} ${loan.customer.lastName}`.trim()
                  : null,
                interestAccrued: result.amountApplied,
              },
              manager,
            );
          }, loan.bankId);
        } catch (e: any) {
          recordError(
            loan.bankId,
            loan.branchId,
            loan.loanNumber ?? loan.id,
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
      // A branch's own run records only that branch's row, and always one
      // row (even when nothing was due) so its history lists every run.
      const saveRows: Partial<InterestCreditingRunEntity>[] = scopeBranchId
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
      // the null-bankId row's WITH CHECK to pass (see billing-reminder
      // .service.ts's equivalent save for the same pattern).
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
