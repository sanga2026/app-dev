import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { AuthService } from '../../../features/auth/auth.service';
import { ScheduleJobModalComponent, JobFrequency, JOB_FREQUENCY_OPTIONS } from '../../../shared/components/modals/schedule-job-modal/schedule-job-modal.component';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';

/**
 * Tier-aware — gated by the 'system-jobs' permission resource
 * (05_system_roles.seed.ts), not a hardcoded role check:
 *  - Super Admin (no bankId) sees/manages the PLATFORM-wide schedule by
 *    default, but can also schedule any INDIVIDUAL bank's own job via the
 *    "Bank" parameter in the Schedule Job modal — the bank-scope parameter
 *    is editable at this tier (see ScheduleJobModalComponent).
 *  - Bank Admin (bankId, no branchId) sees/manages their OWN bank's
 *    schedule only — the modal locks the Bank parameter to their own bank —
 *    gated additionally by the 'system-jobs' Feature Access flag (a Super
 *    Admin can exclude a specific bank from scheduling their own job; see
 *    authService.isFeatureExcluded()).
 * Neither tier has a default schedule — genuinely "not scheduled" is a
 * real, valid state, and scheduling IS the opt-in: nothing runs until an
 * admin explicitly confirms parameters in the modal.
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

  // ── Tier ─────────────────────────────────────────────────────────────────
  readonly ownBankId: string | null = this.authService.getUserProfile()?.bankId ?? null;
  readonly isPlatformTier = !this.ownBankId;
  // Distinct from the 'system-jobs' PBAC resource this whole page/its
  // routes are gated by — see controllable-features.constant.ts for why
  // reusing that key would have blocked read/pause/cancel too, not just
  // create/resume.
  readonly featureExcluded = this.ownBankId ? this.authService.isFeatureExcluded('bank-job-scheduling') : false;

  ngOnInit() {
    if (this.featureExcluded) return; // nothing to load — the template shows the disabled-feature message instead
    this.loadSchedule();
    this.loadRenewalSchedule();
  }

  private formatTime(h: number, m: number): string {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  frequencyLabel(value: JobFrequency | undefined): string {
    return JOB_FREQUENCY_OPTIONS.find((o) => o.value === value)?.label ?? 'Daily';
  }

  // ═══════════════════ Interest Crediting ═══════════════════

  private get scheduleUrl(): string {
    return this.isPlatformTier ? '/accounts/interest-crediting-schedule' : `/accounts/interest-crediting-schedule/bank/${this.ownBankId}`;
  }
  private get runNowUrl(): string {
    return this.isPlatformTier ? '/accounts/run-interest-crediting' : `/accounts/run-interest-crediting/bank/${this.ownBankId}`;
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
    const isOwnScope = this.isPlatformTier ? result.bankId === null : result.bankId === this.ownBankId;
    const scopeLabel = result.bankId === null ? 'Platform-wide' : (result.bankName ?? 'That bank');
    this.msg.add({ severity: 'success', summary: 'Scheduled', detail: `${scopeLabel} interest crediting now runs ${this.frequencyLabel(result.frequency).toLowerCase()}, ${this.formatTime(result.hour, result.minute)}.` });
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
        this.msg.add({ severity: 'success', summary: nowPaused ? 'Paused' : 'Resumed', detail: nowPaused ? 'The job will not fire until resumed.' : `The job will resume firing ${this.frequencyLabel(this.schedule!.frequency).toLowerCase()}, ${this.formatTime(this.schedule!.hour, this.schedule!.minute)}.` });
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.pausingSchedule = false;
        this.msg.add({ severity: 'error', summary: 'Error', detail: err?.error?.message || 'Failed to update the schedule.' });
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
        this.msg.add({ severity: 'success', summary: 'Cancelled', detail: 'No job is scheduled — accounts fall back to manual crediting via account-detail.' });
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.cancellingSchedule = false;
        this.msg.add({ severity: 'error', summary: 'Error', detail: err?.error?.message || 'Failed to cancel the schedule.' });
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
          summary: 'Run complete',
          detail: `Credited ${d.depositAccountsCredited} deposit account(s) totalling ₹${d.totalDepositInterestCredited.toFixed(2)}; accrued interest on ${d.loansAccrued} loan(s).`,
        });
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.runningInterestJob = false;
        this.msg.add({ severity: 'error', summary: 'Error', detail: err?.error?.message || 'Failed to run the interest-crediting job.' });
        this.cdr.detectChanges();
      },
    });
  }

  // ═══════════════════ Deposit Renewal — second card, deliberately
  // self-contained (own state/methods, not generified with the block above)
  // so it can evolve independently and adding a third job later is just
  // another copy of this shape. ═══════════════════

  private get renewalScheduleUrl(): string {
    return this.isPlatformTier ? '/accounts/deposit-renewal-schedule' : `/accounts/deposit-renewal-schedule/bank/${this.ownBankId}`;
  }
  private get renewalRunNowUrl(): string {
    return this.isPlatformTier ? '/accounts/run-deposit-renewal' : `/accounts/run-deposit-renewal/bank/${this.ownBankId}`;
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
    const isOwnScope = this.isPlatformTier ? result.bankId === null : result.bankId === this.ownBankId;
    const scopeLabel = result.bankId === null ? 'Platform-wide' : (result.bankName ?? 'That bank');
    this.msg.add({ severity: 'success', summary: 'Scheduled', detail: `${scopeLabel} deposit renewal now runs ${this.frequencyLabel(result.frequency).toLowerCase()}, ${this.formatTime(result.hour, result.minute)}.` });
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
        this.msg.add({ severity: 'success', summary: nowPaused ? 'Paused' : 'Resumed', detail: nowPaused ? 'The job will not fire until resumed.' : `The job will resume firing ${this.frequencyLabel(this.scheduleRenewal!.frequency).toLowerCase()}, ${this.formatTime(this.scheduleRenewal!.hour, this.scheduleRenewal!.minute)}.` });
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.pausingScheduleRenewal = false;
        this.msg.add({ severity: 'error', summary: 'Error', detail: err?.error?.message || 'Failed to update the schedule.' });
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
        this.msg.add({ severity: 'success', summary: 'Cancelled', detail: 'No job is scheduled — matured deposits wait for manual renewal via account-detail.' });
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.cancellingScheduleRenewal = false;
        this.msg.add({ severity: 'error', summary: 'Error', detail: err?.error?.message || 'Failed to cancel the schedule.' });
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
          summary: 'Run complete',
          detail: `Renewed ${d.accountsRenewed} matured deposit(s) totalling ₹${d.totalInterestRealized.toFixed(2)} interest realized.`,
        });
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.runningRenewalJob = false;
        this.msg.add({ severity: 'error', summary: 'Error', detail: err?.error?.message || 'Failed to run the deposit-renewal job.' });
        this.cdr.detectChanges();
      },
    });
  }
}
