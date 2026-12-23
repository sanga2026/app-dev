import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { AuthService } from '../../../features/auth/auth.service';
import { ScheduleJobModalComponent, JobFrequency, JOB_FREQUENCY_OPTIONS } from '../../../shared/components/modals/schedule-job-modal/schedule-job-modal.component';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';

/**
 * Tier-aware — gated by the 'system-jobs' permission resource
 * (05_system_roles.seed.ts), not a hardcoded role check:
 *  - Interest Crediting / Deposit Renewal are exclusively Bank Admin's own
 *    concern — each bank schedules/runs its own job for its own accounts.
 *    Platform Owner never sees or manages these two (no platform-wide
 *    fallback exists anymore — removed; every bank runs its own, never
 *    something the platform does on a tenant's behalf), gated additionally
 *    by the 'system-jobs' Feature Access flag (a Super Admin can exclude a
 *    specific bank from scheduling its own job; see
 *    authService.isFeatureExcluded()).
 *  - Billing Reminders is the inverse: platform-tier only (see that card's
 *    own comment for why — it's the platform billing the bank, never the
 *    bank's own concern).
 * No default schedule — genuinely "not scheduled" is a real, valid state,
 * and scheduling IS the opt-in: nothing runs until an admin explicitly
 * confirms parameters in the modal.
 *
 * Overview-only page: each card shows just the job description, Run Now,
 * and its own schedule status/actions. Recent-runs history + filters +
 * line-item drill-down live on their own dedicated pages
 * (InterestCreditingRunsComponent / DepositRenewalRunsComponent), reached
 * via each card's "View Recent Runs" link. Designed so additional jobs can
 * be added as more cards here later, each with its own runs sub-page and
 * its own <app-schedule-job-modal> instance (jobKey differs, everything
 * else about the modal is shared).
 */
@Component({
  selector: 'app-system-jobs',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, TranslateModule, ScheduleJobModalComponent, ButtonComponent],
  templateUrl: './system-jobs.component.html',
})
export class SystemJobsComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly msg = inject(MessageService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly authService = inject(AuthService);
  private readonly translate = inject(TranslateService);
  private t(key: string, params?: Record<string, unknown>): string { return this.translate.instant(key, params); }

  // ── Tier ─────────────────────────────────────────────────────────────────
  readonly ownBankId: string | null = this.authService.getUserProfile()?.bankId ?? null;
  readonly isPlatformTier = !this.ownBankId;
  /** Interest crediting and deposit renewal run per branch (2026-12-23),
   * scheduled by the branch manager. The bank has no System Jobs page. */
  readonly ownBranchId: string | null = this.authService.getUserProfile()?.branchId ?? null;
  readonly canSchedule = this.authService.hasPermission('system-jobs', 'update');
  // Distinct from the 'system-jobs' PBAC resource this whole page/its
  // routes are gated by — see controllable-features.constant.ts for why
  // reusing that key would have blocked read/pause/cancel too, not just
  // create/resume.
  readonly featureExcluded = this.ownBankId ? this.authService.isFeatureExcluded('bank-job-scheduling') : false;

  ngOnInit() {
    // Billing Reminders / Loan Reminders have no bank tier at all (see
    // each card's own comment below) — only ever loaded/shown for a
    // platform-tier viewer, and unaffected by the bank-job-scheduling
    // Feature Access flag (that flag gates bank-SCOPED jobs specifically).
    if (this.isPlatformTier) { this.loadBillingReminderSchedule(); this.loadLoanReminderSchedule(); return; }
    // Interest Crediting / Deposit Renewal belong to a branch: nothing to
    // load for a head-office user (the bank menu has no System Jobs).
    if (!this.ownBranchId) return;
    if (this.featureExcluded) return; // nothing else to load — the template shows the disabled-feature message instead
    this.loadSchedule();
    this.loadRenewalSchedule();
  }


  private formatTime(h: number, m: number): string {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  frequencyLabel(value: JobFrequency | undefined): string {
    return this.t(`SCHEDULE_JOB_MODAL.FREQUENCY.${value ?? 'DAILY'}_LABEL`);
  }

  // ═══════════════════ Interest Crediting ═══════════════════

  // Bank-tier only now (see class doc comment) — no platform-wide variant
  // exists anymore, so this always targets the viewer's own bank.
  private get scheduleUrl(): string {
    return `/accounts/interest-crediting-schedule/bank/${this.ownBankId}/branch/${this.ownBranchId}`;
  }
  private get runNowUrl(): string {
    return `/accounts/run-interest-crediting/bank/${this.ownBankId}/branch/${this.ownBranchId}`;
  }

  schedule: { hour: number; minute: number; isPaused: boolean; frequency?: JobFrequency; includeDeposits?: boolean; includeLoans?: boolean; notifyOnCredit?: boolean } | null = null;
  loadingSchedule = false;
  pausingSchedule = false;
  cancellingSchedule = false;
  runningInterestJob = false;
  showScheduleModal = false;

  loadSchedule() {
    this.loadingSchedule = true;
    this.http.get<any>(this.scheduleUrl).subscribe({
      next: (r) => {
        // 'data' may be explicitly null (genuinely "not scheduled") — that's
        // different from the key being absent entirely. `??` can't tell
        // those apart (null ?? r falls through to the whole response), so
        // check presence explicitly.
        this.schedule = (r && typeof r === 'object' && 'data' in r) ? r.data : r;
        this.loadingSchedule = false;
        this.cdr.detectChanges();
      },
      error: () => { this.loadingSchedule = false; this.cdr.detectChanges(); },
    });
  }

  /** Fired by the modal after it successfully PATCHed some scope's schedule
   * — refresh this card only if the scope scheduled was this card's own
   * default view (platform-wide for a platform-tier viewer, own bank for a
   * bank-tier viewer); a platform admin scheduling some OTHER bank via the
   * modal's bank picker doesn't change what this card shows, just gets a
   * confirmation toast naming that bank. */
  onInterestScheduled(result: { bankId: string | null; bankName: string | null; hour: number; minute: number; frequency: JobFrequency }) {
    const isOwnScope = result.bankId === this.ownBankId;
    const scopeLabel = result.bankName ?? this.t(this.ownBranchId ? 'SYSTEM_JOBS.TOAST.YOUR_BRANCH' : 'SYSTEM_JOBS.TOAST.YOUR_BANK');
    this.msg.add({ severity: 'success', summary: this.t('SYSTEM_JOBS.TOAST.SCHEDULED'), detail: this.t('SYSTEM_JOBS.TOAST.INTEREST_SCHEDULED', { scope: scopeLabel, freq: this.frequencyLabel(result.frequency).toLowerCase(), time: this.formatTime(result.hour, result.minute) }) });
    if (isOwnScope) this.loadSchedule();
  }

  togglePause() {
    if (this.pausingSchedule || !this.schedule) return;
    this.pausingSchedule = true;
    const nowPaused = !this.schedule.isPaused;
    this.http.patch<any>(`${this.scheduleUrl}/${nowPaused ? 'pause' : 'resume'}`, {}).subscribe({
      next: (r) => {
        this.pausingSchedule = false;
        this.schedule = r.data ?? r;
        this.msg.add({ severity: 'success', summary: nowPaused ? this.t('SYSTEM_JOBS.TOAST.PAUSED') : this.t('SYSTEM_JOBS.TOAST.RESUMED'), detail: nowPaused ? this.t('SYSTEM_JOBS.TOAST.JOB_PAUSED') : this.t('SYSTEM_JOBS.TOAST.JOB_RESUMED', { freq: this.frequencyLabel(this.schedule!.frequency).toLowerCase(), time: this.formatTime(this.schedule!.hour, this.schedule!.minute) }) });
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.pausingSchedule = false;
        this.msg.add({ severity: 'error', summary: this.t('SYSTEM_JOBS.TOAST.ERROR'), detail: err?.error?.message || this.t('SYSTEM_JOBS.TOAST.UPDATE_FAILED') });
        this.cdr.detectChanges();
      },
    });
  }

  cancelSchedule() {
    if (this.cancellingSchedule || !this.schedule) return;
    this.cancellingSchedule = true;
    this.http.delete<any>(this.scheduleUrl).subscribe({
      next: () => {
        this.cancellingSchedule = false;
        this.schedule = null;
        this.msg.add({ severity: 'success', summary: this.t('SYSTEM_JOBS.TOAST.CANCELLED'), detail: this.t('SYSTEM_JOBS.TOAST.INTEREST_CANCELLED') });
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.cancellingSchedule = false;
        this.msg.add({ severity: 'error', summary: this.t('SYSTEM_JOBS.TOAST.ERROR'), detail: err?.error?.message || this.t('SYSTEM_JOBS.TOAST.CANCEL_FAILED') });
        this.cdr.detectChanges();
      },
    });
  }

  runInterestCreditingNow() {
    if (this.runningInterestJob) return;
    this.runningInterestJob = true;
    this.http.post<any>(this.runNowUrl, {}).subscribe({
      next: (r) => {
        this.runningInterestJob = false;
        const d = r.data ?? r;
        this.msg.add({
          severity: 'success',
          summary: this.t('SYSTEM_JOBS.TOAST.RUN_COMPLETE'),
          detail: this.t('SYSTEM_JOBS.TOAST.INTEREST_DONE', { accounts: d.depositAccountsCredited, total: d.totalDepositInterestCredited.toFixed(2), loans: d.loansAccrued }),
        });
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.runningInterestJob = false;
        this.msg.add({ severity: 'error', summary: this.t('SYSTEM_JOBS.TOAST.ERROR'), detail: err?.error?.message || this.t('SYSTEM_JOBS.TOAST.RUN_FAILED') });
        this.cdr.detectChanges();
      },
    });
  }

  // ═══════════════════ Deposit Renewal — second card, deliberately
  // self-contained (own state/methods, not generified with the block above)
  // so it can evolve independently and adding a third job later is just
  // another copy of this shape. ═══════════════════

  // Bank-tier only now — same reasoning as scheduleUrl/runNowUrl above.
  private get renewalScheduleUrl(): string {
    return `/accounts/deposit-renewal-schedule/bank/${this.ownBankId}/branch/${this.ownBranchId}`;
  }
  private get renewalRunNowUrl(): string {
    return `/accounts/run-deposit-renewal/bank/${this.ownBankId}/branch/${this.ownBranchId}`;
  }

  scheduleRenewal: { hour: number; minute: number; isPaused: boolean; frequency?: JobFrequency; notifyOnRenewal?: boolean } | null = null;
  loadingScheduleRenewal = false;
  pausingScheduleRenewal = false;
  cancellingScheduleRenewal = false;
  runningRenewalJob = false;
  showRenewalScheduleModal = false;

  loadRenewalSchedule() {
    this.loadingScheduleRenewal = true;
    this.http.get<any>(this.renewalScheduleUrl).subscribe({
      next: (r) => {
        this.scheduleRenewal = (r && typeof r === 'object' && 'data' in r) ? r.data : r;
        this.loadingScheduleRenewal = false;
        this.cdr.detectChanges();
      },
      error: () => { this.loadingScheduleRenewal = false; this.cdr.detectChanges(); },
    });
  }

  onRenewalScheduled(result: { bankId: string | null; bankName: string | null; hour: number; minute: number; frequency: JobFrequency }) {
    const isOwnScope = result.bankId === this.ownBankId;
    const scopeLabel = result.bankName ?? this.t(this.ownBranchId ? 'SYSTEM_JOBS.TOAST.YOUR_BRANCH' : 'SYSTEM_JOBS.TOAST.YOUR_BANK');
    this.msg.add({ severity: 'success', summary: this.t('SYSTEM_JOBS.TOAST.SCHEDULED'), detail: this.t('SYSTEM_JOBS.TOAST.RENEWAL_SCHEDULED', { scope: scopeLabel, freq: this.frequencyLabel(result.frequency).toLowerCase(), time: this.formatTime(result.hour, result.minute) }) });
    if (isOwnScope) this.loadRenewalSchedule();
  }

  toggleRenewalPause() {
    if (this.pausingScheduleRenewal || !this.scheduleRenewal) return;
    this.pausingScheduleRenewal = true;
    const nowPaused = !this.scheduleRenewal.isPaused;
    this.http.patch<any>(`${this.renewalScheduleUrl}/${nowPaused ? 'pause' : 'resume'}`, {}).subscribe({
      next: (r) => {
        this.pausingScheduleRenewal = false;
        this.scheduleRenewal = r.data ?? r;
        this.msg.add({ severity: 'success', summary: nowPaused ? this.t('SYSTEM_JOBS.TOAST.PAUSED') : this.t('SYSTEM_JOBS.TOAST.RESUMED'), detail: nowPaused ? this.t('SYSTEM_JOBS.TOAST.JOB_PAUSED') : this.t('SYSTEM_JOBS.TOAST.JOB_RESUMED', { freq: this.frequencyLabel(this.scheduleRenewal!.frequency).toLowerCase(), time: this.formatTime(this.scheduleRenewal!.hour, this.scheduleRenewal!.minute) }) });
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.pausingScheduleRenewal = false;
        this.msg.add({ severity: 'error', summary: this.t('SYSTEM_JOBS.TOAST.ERROR'), detail: err?.error?.message || this.t('SYSTEM_JOBS.TOAST.UPDATE_FAILED') });
        this.cdr.detectChanges();
      },
    });
  }

  cancelRenewalSchedule() {
    if (this.cancellingScheduleRenewal || !this.scheduleRenewal) return;
    this.cancellingScheduleRenewal = true;
    this.http.delete<any>(this.renewalScheduleUrl).subscribe({
      next: () => {
        this.cancellingScheduleRenewal = false;
        this.scheduleRenewal = null;
        this.msg.add({ severity: 'success', summary: this.t('SYSTEM_JOBS.TOAST.CANCELLED'), detail: this.t('SYSTEM_JOBS.TOAST.RENEWAL_CANCELLED') });
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.cancellingScheduleRenewal = false;
        this.msg.add({ severity: 'error', summary: this.t('SYSTEM_JOBS.TOAST.ERROR'), detail: err?.error?.message || this.t('SYSTEM_JOBS.TOAST.CANCEL_FAILED') });
        this.cdr.detectChanges();
      },
    });
  }

  runDepositRenewalNow() {
    if (this.runningRenewalJob) return;
    this.runningRenewalJob = true;
    this.http.post<any>(this.renewalRunNowUrl, {}).subscribe({
      next: (r) => {
        this.runningRenewalJob = false;
        const d = r.data ?? r;
        this.msg.add({
          severity: 'success',
          summary: this.t('SYSTEM_JOBS.TOAST.RUN_COMPLETE'),
          detail: this.t('SYSTEM_JOBS.TOAST.RENEWAL_DONE', { accounts: d.accountsRenewed, total: d.totalInterestRealized.toFixed(2) }),
        });
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.runningRenewalJob = false;
        this.msg.add({ severity: 'error', summary: this.t('SYSTEM_JOBS.TOAST.ERROR'), detail: err?.error?.message || this.t('SYSTEM_JOBS.TOAST.RUN_FAILED') });
        this.cdr.detectChanges();
      },
    });
  }

  // ═══════════════════ Billing Reminders — third card, platform-tier
  // only (no bank-scoped variant exists — see BillingReminderService's
  // class comment on the backend for why). Self-contained, same shape as
  // the two blocks above. ═══════════════════

  schedule2: { hour: number; minute: number; isPaused: boolean; frequency?: JobFrequency } | null = null;
  loadingSchedule2 = false;
  pausingSchedule2 = false;
  cancellingSchedule2 = false;
  runningBillingReminderJob = false;
  showBillingReminderScheduleModal = false;

  loadBillingReminderSchedule() {
    this.loadingSchedule2 = true;
    this.http.get<any>('/banks/billing-reminder-schedule').subscribe({
      next: (r) => {
        this.schedule2 = (r && typeof r === 'object' && 'data' in r) ? r.data : r;
        this.loadingSchedule2 = false;
        this.cdr.detectChanges();
      },
      error: () => { this.loadingSchedule2 = false; this.cdr.detectChanges(); },
    });
  }

  onBillingReminderScheduled(result: { bankId: string | null; bankName: string | null; hour: number; minute: number; frequency: JobFrequency }) {
    this.msg.add({ severity: 'success', summary: this.t('SYSTEM_JOBS.TOAST.SCHEDULED'), detail: this.t('SYSTEM_JOBS.TOAST.BILLING_SCHEDULED', { freq: this.frequencyLabel(result.frequency).toLowerCase(), time: this.formatTime(result.hour, result.minute) }) });
    this.loadBillingReminderSchedule();
  }

  toggleBillingReminderPause() {
    if (this.pausingSchedule2 || !this.schedule2) return;
    this.pausingSchedule2 = true;
    const nowPaused = !this.schedule2.isPaused;
    this.http.patch<any>(`/banks/billing-reminder-schedule/${nowPaused ? 'pause' : 'resume'}`, {}).subscribe({
      next: (r) => {
        this.pausingSchedule2 = false;
        this.schedule2 = r.data ?? r;
        this.msg.add({ severity: 'success', summary: nowPaused ? this.t('SYSTEM_JOBS.TOAST.PAUSED') : this.t('SYSTEM_JOBS.TOAST.RESUMED'), detail: nowPaused ? this.t('SYSTEM_JOBS.TOAST.JOB_PAUSED') : this.t('SYSTEM_JOBS.TOAST.JOB_RESUMED', { freq: this.frequencyLabel(this.schedule2!.frequency).toLowerCase(), time: this.formatTime(this.schedule2!.hour, this.schedule2!.minute) }) });
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.pausingSchedule2 = false;
        this.msg.add({ severity: 'error', summary: this.t('SYSTEM_JOBS.TOAST.ERROR'), detail: err?.error?.message || this.t('SYSTEM_JOBS.TOAST.UPDATE_FAILED') });
        this.cdr.detectChanges();
      },
    });
  }

  cancelBillingReminderSchedule() {
    if (this.cancellingSchedule2 || !this.schedule2) return;
    this.cancellingSchedule2 = true;
    this.http.delete<any>('/banks/billing-reminder-schedule').subscribe({
      next: () => {
        this.cancellingSchedule2 = false;
        this.schedule2 = null;
        this.msg.add({ severity: 'success', summary: this.t('SYSTEM_JOBS.TOAST.CANCELLED'), detail: this.t('SYSTEM_JOBS.TOAST.BILLING_CANCELLED') });
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.cancellingSchedule2 = false;
        this.msg.add({ severity: 'error', summary: this.t('SYSTEM_JOBS.TOAST.ERROR'), detail: err?.error?.message || this.t('SYSTEM_JOBS.TOAST.CANCEL_FAILED') });
        this.cdr.detectChanges();
      },
    });
  }

  runBillingRemindersNow() {
    if (this.runningBillingReminderJob) return;
    this.runningBillingReminderJob = true;
    this.http.post<any>('/banks/run-billing-reminders', {}).subscribe({
      next: (r) => {
        this.runningBillingReminderJob = false;
        const d = r.data ?? r;
        this.msg.add({
          severity: 'success',
          summary: this.t('SYSTEM_JOBS.TOAST.RUN_COMPLETE'),
          detail: this.t('SYSTEM_JOBS.TOAST.BILLING_DONE', { checked: d.subscriptionsChecked, sent: d.remindersSent }),
        });
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.runningBillingReminderJob = false;
        this.msg.add({ severity: 'error', summary: this.t('SYSTEM_JOBS.TOAST.ERROR'), detail: err?.error?.message || this.t('SYSTEM_JOBS.TOAST.RUN_FAILED') });
        this.cdr.detectChanges();
      },
    });
  }

  // ═══════════════════ Loan Overdue Reminders — fourth card,
  // platform-tier only (no bank-scoped variant exists — see
  // LoanReminderService's class comment on the backend for why). Same
  // self-contained shape as the blocks above. ═══════════════════

  schedule3: { hour: number; minute: number; isPaused: boolean; frequency?: JobFrequency } | null = null;
  loadingSchedule3 = false;
  pausingSchedule3 = false;
  cancellingSchedule3 = false;
  runningLoanReminderJob = false;
  showLoanReminderScheduleModal = false;

  loadLoanReminderSchedule() {
    this.loadingSchedule3 = true;
    this.http.get<any>('/loan-reminders/schedule').subscribe({
      next: (r) => {
        this.schedule3 = (r && typeof r === 'object' && 'data' in r) ? r.data : r;
        this.loadingSchedule3 = false;
        this.cdr.detectChanges();
      },
      error: () => { this.loadingSchedule3 = false; this.cdr.detectChanges(); },
    });
  }

  onLoanReminderScheduled(result: { bankId: string | null; bankName: string | null; hour: number; minute: number; frequency: JobFrequency }) {
    this.msg.add({ severity: 'success', summary: this.t('SYSTEM_JOBS.TOAST.SCHEDULED'), detail: this.t('SYSTEM_JOBS.TOAST.LOANREM_SCHEDULED', { freq: this.frequencyLabel(result.frequency).toLowerCase(), time: this.formatTime(result.hour, result.minute) }) });
    this.loadLoanReminderSchedule();
  }

  toggleLoanReminderPause() {
    if (this.pausingSchedule3 || !this.schedule3) return;
    this.pausingSchedule3 = true;
    const nowPaused = !this.schedule3.isPaused;
    this.http.patch<any>(`/loan-reminders/schedule/${nowPaused ? 'pause' : 'resume'}`, {}).subscribe({
      next: (r) => {
        this.pausingSchedule3 = false;
        this.schedule3 = r.data ?? r;
        this.msg.add({ severity: 'success', summary: nowPaused ? this.t('SYSTEM_JOBS.TOAST.PAUSED') : this.t('SYSTEM_JOBS.TOAST.RESUMED'), detail: nowPaused ? this.t('SYSTEM_JOBS.TOAST.JOB_PAUSED') : this.t('SYSTEM_JOBS.TOAST.JOB_RESUMED', { freq: this.frequencyLabel(this.schedule3!.frequency).toLowerCase(), time: this.formatTime(this.schedule3!.hour, this.schedule3!.minute) }) });
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.pausingSchedule3 = false;
        this.msg.add({ severity: 'error', summary: this.t('SYSTEM_JOBS.TOAST.ERROR'), detail: err?.error?.message || this.t('SYSTEM_JOBS.TOAST.UPDATE_FAILED') });
        this.cdr.detectChanges();
      },
    });
  }

  cancelLoanReminderSchedule() {
    if (this.cancellingSchedule3 || !this.schedule3) return;
    this.cancellingSchedule3 = true;
    this.http.delete<any>('/loan-reminders/schedule').subscribe({
      next: () => {
        this.cancellingSchedule3 = false;
        this.schedule3 = null;
        this.msg.add({ severity: 'success', summary: this.t('SYSTEM_JOBS.TOAST.CANCELLED'), detail: this.t('SYSTEM_JOBS.TOAST.LOANREM_CANCELLED') });
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.cancellingSchedule3 = false;
        this.msg.add({ severity: 'error', summary: this.t('SYSTEM_JOBS.TOAST.ERROR'), detail: err?.error?.message || this.t('SYSTEM_JOBS.TOAST.CANCEL_FAILED') });
        this.cdr.detectChanges();
      },
    });
  }

  runLoanRemindersNow() {
    if (this.runningLoanReminderJob) return;
    this.runningLoanReminderJob = true;
    this.http.post<any>('/loan-reminders/run', {}).subscribe({
      next: (r) => {
        this.runningLoanReminderJob = false;
        const d = r.data ?? r;
        this.msg.add({
          severity: 'success',
          summary: this.t('SYSTEM_JOBS.TOAST.RUN_COMPLETE'),
          detail: this.t('SYSTEM_JOBS.TOAST.LOANREM_DONE', { checked: d.loansChecked, sent: d.remindersSent, staff: d.staffNotified }),
        });
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.runningLoanReminderJob = false;
        this.msg.add({ severity: 'error', summary: this.t('SYSTEM_JOBS.TOAST.ERROR'), detail: err?.error?.message || this.t('SYSTEM_JOBS.TOAST.RUN_FAILED') });
        this.cdr.detectChanges();
      },
    });
  }
}
