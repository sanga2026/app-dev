import {
  Component, EventEmitter, Input, Output, OnChanges, SimpleChanges,
  inject, ChangeDetectorRef,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TooltipModule } from 'primeng/tooltip';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { BankFilterComponent } from '../../ui/bank-filter/bank-filter.component';
import { ButtonComponent } from '../../ui/button/button.component';
import { ModalShellComponent } from '../../ui/modal-shell/modal-shell.component';
import { SearchSelectComponent, SearchSelectOption } from '../../ui/search-select/search-select.component';

export type JobFrequency = 'DAILY' | 'EVERY_12_HOURS' | 'EVERY_6_HOURS' | 'HOURLY';

/** Mirrors api/src/common/utils/cron-frequency.util.ts's JOB_FREQUENCY_OPTIONS
 * — labels/descriptions only, the actual cron-building logic stays backend-only. */
export const JOB_FREQUENCY_OPTIONS: { value: JobFrequency; label: string; description: string }[] = [
  { value: 'DAILY', label: 'Daily', description: 'Once a day, at the time below.' },
  { value: 'EVERY_12_HOURS', label: 'Every 12 Hours', description: 'Twice a day, 12 hours apart, starting from the time below.' },
  { value: 'EVERY_6_HOURS', label: 'Every 6 Hours', description: 'Four times a day, 6 hours apart, starting from the time below.' },
  { value: 'HOURLY', label: 'Hourly', description: 'Every hour, at the minute below — the hour itself is ignored.' },
];

interface ScheduleParams {
  hour: number; minute: number; isPaused?: boolean;
  frequency: JobFrequency;
  includeDeposits?: boolean; includeLoans?: boolean; notifyOnCredit?: boolean; // interest-crediting only
  notifyOnRenewal?: boolean; // deposit-renewal only
}

/**
 * Generic "Schedule Job" modal — every scheduled job on the System Jobs page
 * (Interest Crediting, Deposit Renewal, and any future one) opens this same
 * modal rather than each hand-rolling its own. It shows every parameter a
 * schedule actually has — bank scope, run frequency, time of day, and
 * whatever job-specific knobs that job's own run() logic respects — with the
 * CURRENT value pre-filled as the default, and lets the user accept or
 * change each before confirming. Each job's specific parameter set is its
 * own "signature": `jobKey` drives which extra fields render below the
 * shared bank/frequency/time ones (see the *ngIf blocks keyed off it in the
 * template) — adding a new job with different parameters means adding one
 * more such block, not touching the shared plumbing.
 *
 * Every parameter beyond hour/minute defaults to exactly what that job's
 * behavior was before these existed (see the backend's resolveParams() in
 * each service) — scheduling without touching a field never silently
 * changes behavior for an admin who doesn't know it's there.
 *
 * Bank-scope parameter rule (per product decision):
 *  - Platform tier (Platform Owner): editable — defaults to "Platform-wide (all
 *    banks)" but can be pointed at any single bank instead, which schedules
 *    THAT bank's own job rather than the platform-wide one. The backend
 *    already allows a platform user to hit any bank's schedule endpoint
 *    (TenantScope.assertBankAccess short-circuits for platform users) — this
 *    modal is what actually exposes that capability in the UI.
 *  - Bank tier (Bank Admin): locked to their own bank, shown as plain text,
 *    never a picker — every other parameter stays fully editable.
 *
 * Deliberately owns its own HTTP calls (fetch current schedule for whatever
 * scope is selected, submit the new one) rather than taking them as
 * callbacks — letting the user change bank scope at platform tier means the
 * "current schedule" being previewed has to be re-fetched per scope, which
 * is naturally the modal's own concern, not the parent page's.
 */
@Component({
  selector: 'app-schedule-job-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TooltipModule, TranslateModule, BankFilterComponent, ButtonComponent, ModalShellComponent, SearchSelectComponent],
  templateUrl: './schedule-job-modal.component.html',
})
export class ScheduleJobModalComponent implements OnChanges {
  @Input() visible = false;
  @Output() visibleChange = new EventEmitter<boolean>();

  @Input() jobKey!: 'interest-crediting' | 'deposit-renewal' | 'billing-reminder' | 'loan-reminder';
  @Input() jobTitle = '';
  @Input() jobIcon = 'pi-clock';
  @Input() jobIconGradient = 'from-slate-500 to-slate-600';
  @Input() isPlatformTier = false;
  @Input() ownBankId: string | null = null;
  /** False for jobs with no per-bank concept at all (billing-reminder is
   * always one platform-wide sweep — see BillingReminderService's class
   * comment) — hides the Bank-scope form-group entirely and pins
   * effectiveBankId to null regardless of tier. */
  @Input() allowBankScope = true;

  /** Emits after a successful schedule so the parent can refresh its own
   * card if the scope scheduled was its own default (platform-wide for a
   * platform-tier caller, own bank for a bank-tier caller) — a platform user
   * scheduling some OTHER bank via the picker doesn't need the parent to
   * refresh anything, just a confirmation toast, which this modal itself
   * doesn't own (parent shows it on receiving this event). */
  @Output() scheduled = new EventEmitter<{ bankId: string | null; bankName: string | null; hour: number; minute: number; frequency: JobFrequency }>();

  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private translate = inject(TranslateService);

  readonly frequencyOptions = JOB_FREQUENCY_OPTIONS;
  get frequencySelectOptions(): SearchSelectOption[] {
    return this.frequencyOptions.map((opt) => ({ value: opt.value, label: this.translate.instant(this.frequencyLabelKey(opt.value)) }));
  }

  private readonly frequencyLabelKeys: Record<JobFrequency, string> = {
    DAILY: 'SCHEDULE_JOB_MODAL.FREQUENCY.DAILY_LABEL',
    EVERY_12_HOURS: 'SCHEDULE_JOB_MODAL.FREQUENCY.EVERY_12_HOURS_LABEL',
    EVERY_6_HOURS: 'SCHEDULE_JOB_MODAL.FREQUENCY.EVERY_6_HOURS_LABEL',
    HOURLY: 'SCHEDULE_JOB_MODAL.FREQUENCY.HOURLY_LABEL',
  };
  private readonly frequencyDescriptionKeys: Record<JobFrequency, string> = {
    DAILY: 'SCHEDULE_JOB_MODAL.FREQUENCY.DAILY_DESC',
    EVERY_12_HOURS: 'SCHEDULE_JOB_MODAL.FREQUENCY.EVERY_12_HOURS_DESC',
    EVERY_6_HOURS: 'SCHEDULE_JOB_MODAL.FREQUENCY.EVERY_6_HOURS_DESC',
    HOURLY: 'SCHEDULE_JOB_MODAL.FREQUENCY.HOURLY_DESC',
  };

  selectedBankId: string | null = null; // platform tier only; null = platform-wide
  ownBankName: string | null = null;

  hour = 1;
  minute = 0;
  frequency: JobFrequency = 'DAILY';
  includeDeposits = true;
  includeLoans = true;
  notifyOnCredit = false;
  notifyOnRenewal = true;

  loadingCurrent = false;
  currentSchedule: ScheduleParams | null = null;
  saving = false;
  error: string | null = null;

  frequencyLabelKey(value: JobFrequency): string {
    return this.frequencyLabelKeys[value] ?? this.frequencyLabelKeys.DAILY;
  }

  get frequencyDescription(): string {
    return this.translate.instant(this.frequencyDescriptionKeys[this.frequency] ?? this.frequencyDescriptionKeys.DAILY);
  }

  frequencyLabel(value: JobFrequency | undefined): string {
    return this.translate.instant(value ? this.frequencyLabelKey(value) : this.frequencyLabelKeys.DAILY);
  }

  formatTime(h: number, m: number): string {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  get timeValue(): string {
    return `${String(this.hour).padStart(2, '0')}:${String(this.minute).padStart(2, '0')}`;
  }
  set timeValue(v: string) {
    const [h, m] = v.split(':').map(Number);
    if (Number.isFinite(h)) this.hour = h;
    if (Number.isFinite(m)) this.minute = m;
  }

  /** The bank id this modal is actually about right now — null only ever
   * means "the platform-wide schedule," never "unset." Always null for a
   * job with no bank-scope concept at all (see allowBankScope). */
  get effectiveBankId(): string | null {
    if (!this.allowBankScope) return null;
    return this.isPlatformTier ? this.selectedBankId : this.ownBankId;
  }

  get scopeLabel(): string {
    if (this.effectiveBankId === null) return this.translate.instant('SCHEDULE_JOB_MODAL.FORM.PLATFORM_WIDE_PLACEHOLDER');
    return this.isPlatformTier ? (this.bankNameForSelected ?? '…') : (this.ownBankName ?? '…');
  }

  private bankNameForSelected: string | null = null;

  ngOnChanges(changes: SimpleChanges) {
    if (changes['visible'] && this.visible) {
      this.error = null;
      this.selectedBankId = null;
      this.bankNameForSelected = null;
      if (this.allowBankScope && !this.isPlatformTier && this.ownBankId) this.loadOwnBankName();
      this.loadCurrentSchedule();
    }
  }

  private loadOwnBankName() {
    this.http.get<any>(`/banks/${this.ownBankId}`).subscribe({
      next: (r) => { this.ownBankName = (r.data ?? r)?.name ?? null; this.cdr.detectChanges(); },
      error: () => {},
    });
  }

  onBankScopeChange(bankId: string | null) {
    this.selectedBankId = bankId;
    this.bankNameForSelected = null;
    if (bankId) {
      this.http.get<any>(`/banks/${bankId}`).subscribe({
        next: (r) => { this.bankNameForSelected = (r.data ?? r)?.name ?? null; this.cdr.detectChanges(); },
        error: () => {},
      });
    }
    this.loadCurrentSchedule();
  }

  /** billing-reminder/loan-reminder's schedule endpoints each live on their
   * own flat controller (/banks/billing-reminder-schedule,
   * /loan-reminders/schedule) rather than AccountsGlobalController
   * (/accounts/...) like the other two jobs — and never take a /bank/:id
   * suffix, since neither has a bank-scoped variant at all (see
   * LoanReminderService's class comment for why). */
  private get scheduleUrl(): string {
    if (this.jobKey === 'billing-reminder') return '/banks/billing-reminder-schedule';
    if (this.jobKey === 'loan-reminder') return '/loan-reminders/schedule';
    return this.effectiveBankId
      ? `/accounts/${this.jobKey}-schedule/bank/${this.effectiveBankId}`
      : `/accounts/${this.jobKey}-schedule`;
  }

  private applyDefaults() {
    this.hour = 1; this.minute = 0; this.frequency = 'DAILY';
    this.includeDeposits = true; this.includeLoans = true; this.notifyOnCredit = false;
    this.notifyOnRenewal = true;
    if (this.jobKey === 'billing-reminder') { this.hour = 0; this.frequency = 'HOURLY'; }
    if (this.jobKey === 'loan-reminder') { this.hour = 9; this.frequency = 'DAILY'; }
  }

  private loadCurrentSchedule() {
    this.loadingCurrent = true;
    this.currentSchedule = null;
    this.http.get<any>(this.scheduleUrl).subscribe({
      next: (r) => {
        const data: ScheduleParams | null = (r && typeof r === 'object' && 'data' in r) ? r.data : r;
        this.currentSchedule = data ?? null;
        if (data) {
          this.hour = data.hour; this.minute = data.minute; this.frequency = data.frequency ?? 'DAILY';
          if (this.jobKey === 'interest-crediting') {
            this.includeDeposits = data.includeDeposits ?? true;
            this.includeLoans = data.includeLoans ?? true;
            this.notifyOnCredit = data.notifyOnCredit ?? false;
          } else if (this.jobKey === 'deposit-renewal') {
            this.notifyOnRenewal = data.notifyOnRenewal ?? true;
          }
        } else {
          this.applyDefaults();
        }
        this.loadingCurrent = false;
        this.cdr.detectChanges();
      },
      error: () => { this.loadingCurrent = false; this.currentSchedule = null; this.applyDefaults(); this.cdr.detectChanges(); },
    });
  }

  confirm() {
    if (this.saving) return;
    this.saving = true;
    this.error = null;
    const body: ScheduleParams = this.jobKey === 'interest-crediting'
      ? { hour: this.hour, minute: this.minute, frequency: this.frequency, includeDeposits: this.includeDeposits, includeLoans: this.includeLoans, notifyOnCredit: this.notifyOnCredit }
      : this.jobKey === 'deposit-renewal'
        ? { hour: this.hour, minute: this.minute, frequency: this.frequency, notifyOnRenewal: this.notifyOnRenewal }
        : { hour: this.hour, minute: this.minute, frequency: this.frequency };
    this.http.patch<any>(this.scheduleUrl, body).subscribe({
      next: () => {
        this.saving = false;
        this.scheduled.emit({
          bankId: this.effectiveBankId,
          bankName: this.effectiveBankId ? this.scopeLabel : null,
          hour: this.hour, minute: this.minute, frequency: this.frequency,
        });
        this.close();
      },
      error: (err) => {
        this.saving = false;
        this.error = err?.error?.message || this.translate.instant('SCHEDULE_JOB_MODAL.ERRORS.SCHEDULE_FAILED');
        this.cdr.detectChanges();
      },
    });
  }

  close() {
    if (this.saving) return;
    this.visible = false;
    this.visibleChange.emit(false);
  }

  onVisibleChange(v: boolean) {
    this.visible = v;
    this.visibleChange.emit(v);
  }
}
