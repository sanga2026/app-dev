import { Component, Input, Output, EventEmitter, OnChanges, SimpleChanges, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject, takeUntil, finalize } from 'rxjs';

import { ModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { BankFilterComponent } from '../../../shared/components/ui/bank-filter/bank-filter.component';
import { BranchFilterComponent } from '../../../shared/components/ui/branch-filter/branch-filter.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import { getFieldErrorMessage } from '../../../shared/utils/validation.util';
import { formatTicketNumber } from '../../../shared/utils/ticket-number.util';
import { RESTRICTED_RESOURCES, areaKey } from '../../../shared/components/support-access/support-access.types';

interface TicketSummary {
  id: string;
  ticketNumber: number;
  title: string;
  status: string;
  priority: string;
}

function atLeastOneResource(getSelected: () => string[]) {
  return () => (getSelected().length > 0 ? null : { required: true });
}

/**
 * Modal (opened from MySupportAccessRequestsComponent's "New Request"
 * button) for opening a break-glass request. Built directly on
 * ModalShellComponent (not ConfirmModalComponent) — this is a real form,
 * not an "are you sure?" prompt, so it gets the app's standard form-modal
 * chrome instead (left-aligned header + X close, bottom-right Cancel/
 * Submit footer) rather than ConfirmModalComponent's centered warning-icon/
 * danger-button treatment, which reads as destructive and doesn't fit a
 * plain create action. Pick a bank (required), optionally narrow to one
 * branch — leaving branch empty routes the request to that bank's Bank
 * Admin same as before branch-targeting existed; picking a branch routes
 * it to ONLY that branch's manager-tier staff (see SupportAccessService
 * .create()'s decidingUsers query). Bank/branchId aren't reactive-form
 * controls (BankFilterComponent/BranchFilterComponent are plain
 * [(ngModel)]-shaped, not ControlValueAccessors) — validated alongside the
 * resources picklist the same "outside the FormGroup" way the old form
 * already did.
 */
@Component({
  selector: 'app-request-support-access',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, TranslateModule, ModalShellComponent, ButtonComponent, BankFilterComponent, BranchFilterComponent, SearchSelectComponent],
  templateUrl: './request-support-access.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RequestSupportAccessComponent implements OnChanges, OnDestroy {
  @Input() visible = false;
  @Output() visibleChange = new EventEmitter<boolean>();
  /** Fires after a successful submission — the consuming page reloads its
   * list; navigation away isn't this component's call anymore now that
   * it's a modal, not a routed page. */
  @Output() created = new EventEmitter<void>();

  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private messageService = inject(MessageService);
  private fb = inject(FormBuilder);
  private translate = inject(TranslateService);
  private destroy$ = new Subject<void>();

  public readonly restrictedResources = RESTRICTED_RESOURCES;

  // Declared BEFORE `form` — the resources control's validator runs
  // synchronously the moment fb.group() constructs it (Angular computes a
  // control's initial status in its constructor), and that validator's
  // closure reads `this.formResources` via the selectedResources getter. If
  // `form` were initialized first, formResources would still be undefined
  // at that point (class field initializers run in declaration order) and
  // the validator would throw immediately, breaking the whole component.
  public formResources: Record<string, boolean> = {};
  public resourcesTouched = false;
  public bankTouched = false;

  public form: FormGroup = this.fb.group({
    reason: ['', [Validators.required, Validators.minLength(10), Validators.maxLength(500)]],
    ticketId: [null, Validators.required],
    scope: ['READ_ONLY', Validators.required],
    durationMinutes: ['60', [Validators.required]],
    resources: [[], [atLeastOneResource(() => this.selectedResources)]],
  });

  public selectedBankId: string | null = null;
  public selectedBankName: string | null = null;
  public selectedBranchId: string | null = null;
  public selectedBranchName: string | null = null;

  public ticketOptions: SearchSelectOption[] = [];
  public isLoadingTickets = false;

  readonly areaKey = areaKey;

  /** The lengths the API accepts; the bank sees the length before it says yes. */
  public get durationSelectOptions(): SearchSelectOption[] {
    return [30, 60, 120, 240, 480].map((m) => ({
      value: String(m),
      label: m < 60
        ? this.translate.instant('SUPPORT_VIEW.LENGTH_M', { m })
        : this.translate.instant('SUPPORT_VIEW.LENGTH_H', { h: m / 60 }),
    }));
  }

  /** Tick every area at once (or clear them). */
  toggleAllResources() {
    const all = this.selectedResources.length < this.restrictedResources.length;
    for (const r of this.restrictedResources) this.formResources[r] = all;
    this.resourcesTouched = true;
    this.form.get('resources')?.setValue(this.selectedResources);
    this.form.get('resources')?.updateValueAndValidity();
  }

  public get scopeSelectOptions(): SearchSelectOption[] {
    return [
      { value: 'READ_ONLY', label: this.translate.instant('SUPPORT_ACCESS.SCOPE_READ_ONLY') },
      { value: 'READ_WRITE', label: this.translate.instant('SUPPORT_ACCESS.SCOPE_READ_WRITE') },
    ];
  }

  public isSubmitting = false;
  /** Shown as a banner at the top of the modal, not just a toast — matches
   * every other multi-field onboard modal's convention (see
   * branch-onboard-modal/customer-onboard-modal) so a submit failure stays
   * visible regardless of where the user has scrolled to, instead of only
   * flashing by in a toast. */
  public apiError: string | null = null;

  ngOnChanges(changes: SimpleChanges) {
    // Reset to a blank form every time the modal is (re)opened — otherwise
    // a second request in the same session would silently reopen with the
    // previous request's bank/branch/reason/resources still selected.
    if (changes['visible'] && this.visible) this.resetForm();
  }

  private resetForm() {
    this.form.reset({ reason: '', ticketId: null, scope: 'READ_ONLY', durationMinutes: '60', resources: [] });
    this.formResources = {};
    this.resourcesTouched = false;
    this.bankTouched = false;
    this.selectedBankId = null;
    this.selectedBankName = null;
    this.selectedBranchId = null;
    this.selectedBranchName = null;
    this.ticketOptions = [];
    this.apiError = null;
  }

  onModalVisibleChange(v: boolean) {
    this.visible = v;
    this.visibleChange.emit(v);
  }

  close() {
    this.onModalVisibleChange(false);
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  onBankChange(bankId: string | null, bankName?: string) {
    this.bankTouched = true;
    this.selectedBankId = bankId;
    this.selectedBankName = bankName ?? null;
    this.selectedBranchId = null;
    this.selectedBranchName = null;
    this.ticketOptions = [];
    this.form.get('ticketId')?.setValue(null);
    if (bankId) this.loadTickets(bankId, null);
    this.cdr.markForCheck();
  }

  onBranchChange(branchId: string | null, branchName?: string) {
    this.selectedBranchId = branchId;
    this.selectedBranchName = branchName ?? null;
    // The ticket picker's scope depends on which target the request is
    // actually for — a branch-targeted request should only cite that
    // branch's own tickets, and a bank-wide one shouldn't cite a ticket
    // filed against some unrelated branch of that bank. Whatever was
    // already picked almost certainly falls outside the new scope, so
    // clear it rather than silently leaving a now-mismatched selection.
    this.ticketOptions = [];
    this.form.get('ticketId')?.setValue(null);
    if (this.selectedBankId) this.loadTickets(this.selectedBankId, branchId);
  }

  /** `branchId` null means "bank-wide request" — scoped to that bank's
   * bank-level tickets only (bankLevelOnly:true), not every branch's. A
   * non-null `branchId` scopes to that one branch's tickets instead. */
  private loadTickets(bankId: string, branchId: string | null) {
    this.isLoadingTickets = true;
    const params: Record<string, string> = { bankId, limit: '200', offset: '0' };
    if (branchId) params['branchId'] = branchId;
    else params['bankLevelOnly'] = 'true';
    this.http.get<any>('/tickets', { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingTickets = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          const tickets: TicketSummary[] = res?.data ?? res ?? [];
          this.ticketOptions = tickets.map((t) => ({
            value: t.id,
            label: `${formatTicketNumber(t.ticketNumber)} — ${t.title}`,
            sublabel: `${t.status} · ${t.priority}`,
          }));
        },
        error: () => { this.ticketOptions = []; },
      });
  }

  toggleResource(resource: string) {
    this.formResources[resource] = !this.formResources[resource];
    this.resourcesTouched = true;
    this.form.get('resources')?.setValue(this.selectedResources);
    this.form.get('resources')?.updateValueAndValidity();
  }

  get selectedResources(): string[] {
    return this.restrictedResources.filter((r) => this.formResources[r]);
  }

  get resourcesInvalid(): boolean {
    return this.resourcesTouched && this.selectedResources.length === 0;
  }

  get bankInvalid(): boolean {
    return this.bankTouched && !this.selectedBankId;
  }

  isFieldInvalid(field: string): boolean {
    const control = this.form.get(field);
    return !!(control && control.invalid && (control.dirty || control.touched));
  }

  errorMsg(field: string, label: string): string {
    return getFieldErrorMessage(this.form.get(field), label, this.translate);
  }

  get canSubmit(): boolean {
    return this.form.valid && this.selectedResources.length > 0 && !!this.selectedBankId;
  }

  submit() {
    this.bankTouched = true;
    this.resourcesTouched = true;
    this.form.markAllAsTouched();
    if (!this.canSubmit || this.isSubmitting) return;

    this.isSubmitting = true;
    this.apiError = null;
    const v = this.form.value;
    this.http.post<any>('/support-access', {
      bankId: this.selectedBankId,
      branchId: this.selectedBranchId ?? undefined,
      reason: v.reason.trim(),
      ticketId: v.ticketId,
      resources: this.selectedResources,
      scope: v.scope,
      durationMinutes: Number(v.durationMinutes) || 60,
    })
      .pipe(finalize(() => { this.isSubmitting = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.messageService.add({
            severity: 'success',
            summary: this.translate.instant('SUPPORT_ACCESS.REQUEST_SUCCESS'),
            detail: this.selectedBranchId
              ? this.translate.instant('SUPPORT_ACCESS.REQUEST_SUCCESS_DETAIL_BRANCH', { branch: this.selectedBranchName })
              : this.translate.instant('SUPPORT_ACCESS.REQUEST_SUCCESS_DETAIL_BANK', { bank: this.selectedBankName }),
          });
          this.close();
          this.created.emit();
        },
        error: (err) => {
          const m = Array.isArray(err?.error?.message) ? err.error.message[0] : err?.error?.message;
          const detail = m || this.translate.instant('SUPPORT_ACCESS.REQUEST_FAILED');
          this.messageService.add({
            severity: 'error',
            summary: this.translate.instant('SUPPORT_ACCESS.REQUEST_FAILED'),
            detail,
          });
          this.apiError = detail;
        },
      });
  }
}
