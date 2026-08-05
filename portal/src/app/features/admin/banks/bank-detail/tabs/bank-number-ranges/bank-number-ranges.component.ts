import { Component, Input, OnInit, OnChanges, SimpleChanges, OnDestroy, inject, signal, ChangeDetectorRef } from '@angular/core';
import { scrollToFirstInvalidField } from '../../../../../../core/utils/form-scroll.util';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HttpClient } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { DialogModule } from 'primeng/dialog';

import { StatusBadgeComponent } from '../../../../../../shared/components/ui/status-badge/status-badge.component';
import { EmptyStateComponent } from '../../../../../../shared/components/ui/empty-state/empty-state.component';
import { LoadingSkeletonComponent } from '../../../../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { HasPermissionDirective } from '../../../../../../shared/directives/has-permission.directive';
import { ConfirmModalComponent } from '../../../../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { AuthService } from '../../../../../auth/auth.service';
import { getFieldErrorMessage } from '../../../../../../shared/utils/validation.util';

// Every type here corresponds to an actual `getNextNumber(bankId, type)` call
// site in the API — kept in sync manually since number-range "type" is a free
// string, not a shared enum between frontend/backend. Transaction references
// were deliberately moved OFF number ranges (see reference-generator.util.ts,
// generateReference()) to avoid a hot-row lock on high-volume postings, so
// there is intentionally no TRANSACTION/INVOICE option here — configuring
// one would do nothing.
const CORE_SEQUENCE_TYPES = [
  { value: 'CUSTOMER',     label: 'Customer Number (CIF)' },
  { value: 'BRANCH',       label: 'Branch Code'           },
  { value: 'LOAN',         label: 'Loan Application'      },
  { value: 'LOAN_ACCOUNT', label: 'Loan Account (Disbursement)' },
  { value: 'SAVINGS',      label: 'Savings Account (generic fallback for all account types)' },
];

// Optional, finer-grained sequences — accounts.service.ts tries
// `ACCOUNT_<accountType>` first and only falls back to the generic SAVINGS
// range (then a timestamp) if a bank hasn't configured one. Configuring
// these is never required, only for banks that want distinct numbering per
// account type (e.g. Current accounts numbered separately from Savings).
const ACCOUNT_TYPE_SEQUENCE_TYPES = [
  { value: 'ACCOUNT_SAVINGS',           label: 'Account: Savings'              },
  { value: 'ACCOUNT_SAVINGS_BASIC',     label: 'Account: Savings (Basic/PMJDY)'},
  { value: 'ACCOUNT_CURRENT',           label: 'Account: Current'              },
  { value: 'ACCOUNT_FIXED_DEPOSIT',     label: 'Account: Fixed Deposit'        },
  { value: 'ACCOUNT_RECURRING_DEPOSIT', label: 'Account: Recurring Deposit'    },
  { value: 'ACCOUNT_NRE_SAVINGS',       label: 'Account: NRE Savings'          },
  { value: 'ACCOUNT_NRO_SAVINGS',       label: 'Account: NRO Savings'          },
  { value: 'ACCOUNT_CASH_CREDIT',       label: 'Account: Cash Credit'          },
  { value: 'ACCOUNT_OVERDRAFT',         label: 'Account: Overdraft'            },
  { value: 'ACCOUNT_HOME_LOAN',         label: 'Account: Home Loan'            },
  { value: 'ACCOUNT_PERSONAL_LOAN',     label: 'Account: Personal Loan'        },
  { value: 'ACCOUNT_AUTO_LOAN',         label: 'Account: Auto Loan'            },
  { value: 'ACCOUNT_GOLD_LOAN',         label: 'Account: Gold Loan'            },
  { value: 'ACCOUNT_EDUCATION_LOAN',    label: 'Account: Education Loan'       },
];

const SEQUENCE_TYPES = [...CORE_SEQUENCE_TYPES, ...ACCOUNT_TYPE_SEQUENCE_TYPES];

@Component({
  selector: 'app-bank-number-ranges',
  standalone: true,
  imports: [
    CommonModule, FormsModule, ReactiveFormsModule, TranslateModule,
    DialogModule,
    StatusBadgeComponent, EmptyStateComponent, LoadingSkeletonComponent, HasPermissionDirective,
    ConfirmModalComponent,
  ],
  templateUrl: './bank-number-ranges.component.html',
})
export class BankNumberRangesComponent implements OnInit, OnChanges, OnDestroy {
  // When bound (Bank Detail "Number Ranges" tab) → strictly bank-scoped.
  // When omitted (global "Manage Number Ranges" page) → global mode: lists
  // across every bank, and the dialog exposes a Bank-scope picker — mirrors
  // BankAccountProductsComponent's isGlobalMode pattern for consistency.
  @Input() bankId?: string | null;

  get isGlobalMode(): boolean { return !this.bankId; }
  /** Unlike account products, a number range always belongs to exactly one
   * bank (no platform-level template concept) — so the bank field is never
   * optional here, just locked for a bank-scoped viewer vs freely searchable
   * for a platform user creating a brand-new sequence. */
  get bankFieldLocked(): boolean { return !!this.editing || !!this.currentUserBankId; }

  readonly bankScopedSubtitle = "Configure ID generation sequences for this bank's branches and operations.";

  private http = inject(HttpClient);
  private fb   = inject(FormBuilder);
  private cdr  = inject(ChangeDetectorRef);
  private messageService = inject(MessageService);
  private translate = inject(TranslateService);
  private authService = inject(AuthService);
  private destroy$ = new Subject<void>();

  loading  = signal(true);
  saving   = signal(false);
  bootstrapping = signal(false);
  ranges   = signal<any[]>([]);
  showDialog = false;
  editing: any = null;
  saveError: string | null = null;

  /** The logged-in user's own bank — null for a platform user (Super Admin). */
  currentUserBankId: string | null = null;

  // ── Bank scope picker (global mode only) ────────────────────────────────
  resolvedBank: any = null;
  bankQuery             = '';
  bankSuggestions: any[] = [];
  showBankDropdown      = false;
  isSearchingBank       = false;
  private bankSearch$   = new Subject<string>();

  readonly sequenceTypes = SEQUENCE_TYPES;
  readonly coreSequenceTypes = CORE_SEQUENCE_TYPES;
  readonly accountTypeSequenceTypes = ACCOUNT_TYPE_SEQUENCE_TYPES;

  form = this.fb.group({
    type:        ['', Validators.required],
    prefix:      [''],
    separator:   ['-'],
    startNumber: [1000, [Validators.required, Validators.min(1)]],
    endNumber:   [99999999, [Validators.required, Validators.min(1)]],
    padding:     [6],
  });

  ngOnInit() {
    this.currentUserBankId = this.authService.getUserProfile()?.bankId ?? null;
    this.loadRanges();
    this.bankSearch$.pipe(debounceTime(300), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe(q => this._searchBanks(q));
  }
  ngOnChanges(c: SimpleChanges) { if (c['bankId'] && !c['bankId'].firstChange) this.loadRanges(); }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  // ── Bank search (global mode) ────────────────────────────────────────────
  onBankQueryChange(q: string) {
    this.bankQuery = q;
    if (this.resolvedBank) this.resolvedBank = null;
    if (!q || q.length < 2) { this.bankSuggestions = []; this.showBankDropdown = false; this.cdr.detectChanges(); return; }
    this.bankSearch$.next(q);
  }

  private _searchBanks(q: string) {
    this.isSearchingBank  = true;
    this.showBankDropdown = true;
    this.http.get<any>(`/banks?search=${encodeURIComponent(q)}&limit=8&offset=0`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSearchingBank = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (r) => { this.bankSuggestions = r.data || r || []; this.cdr.detectChanges(); } });
  }

  selectBank(bank: any) {
    this.resolvedBank     = bank;
    this.bankQuery        = bank.name;
    this.bankSuggestions  = [];
    this.showBankDropdown = false;
  }

  clearBank() {
    this.resolvedBank = null;
    this.bankQuery    = '';
  }

  onBankBlur() {
    setTimeout(() => { this.showBankDropdown = false; this.cdr.detectChanges(); }, 200);
  }

  /** Bank-scoped users never get a choice — silently resolve + lock their own bank. */
  private _prefillOwnBank() {
    if (!this.currentUserBankId) return;
    this.http.get<any>(`/banks/${this.currentUserBankId}`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (r) => { this.resolvedBank = r.data ?? r; this.bankQuery = this.resolvedBank?.name ?? ''; this.cdr.detectChanges(); } });
  }

  loadRanges() {
    this.loading.set(true);
    const url = this.isGlobalMode ? '/number-ranges' : `/number-ranges?bankId=${this.bankId}`;
    this.http.get<any>(url)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => { this.ranges.set(res.data ?? res ?? []); },
        error: () => this.loading.set(false),
      });
  }

  bootstrapDefaults() {
    if (!this.bankId || this.bootstrapping()) return;
    this.bootstrapping.set(true);
    this.http.post<any>('/number-ranges/bootstrap', { bankId: this.bankId })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.bootstrapping.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          const createdCount = res.data?.created?.length ?? 0;
          this.messageService.add({
            severity: createdCount > 0 ? 'success' : 'info',
            summary: createdCount > 0 ? 'Defaults Created' : 'Already Configured',
            detail: res.message,
          });
          if (createdCount > 0) this.loadRanges();
        },
        error: (err) => this.messageService.add({
          severity: 'error',
          summary: this.translate.instant('COMMON.ERROR'),
          detail: err?.error?.message || 'Could not generate default sequences.',
        }),
      });
  }

  openDialog(range?: any) {
    this.editing = range ?? null;
    this.saveError = null;
    this.form.reset({ separator: '-', startNumber: 1000, endNumber: 99999999, padding: 6 });
    this.resolvedBank = null; this.bankQuery = '';
    if (range) {
      this.form.patchValue(range);
      this.form.get('type')?.disable();
      this.resolvedBank = range.bankId ? (range.bank ?? { id: range.bankId, name: range.bank?.name }) : null;
      this.bankQuery    = this.resolvedBank?.name ?? '';
    } else {
      this.form.get('type')?.enable();
      if (this.isGlobalMode) this._prefillOwnBank();
    }
    this.showDialog = true;
  }

  save() {
    if (this.form.invalid) { this.form.markAllAsTouched(); this.cdr.detectChanges(); scrollToFirstInvalidField(document.body); return; }
    if (this.isGlobalMode && !this.editing && !this.resolvedBank) {
      this.saveError = 'Select which bank this sequence belongs to.';
      this.cdr.detectChanges();
      return;
    }
    this.saving.set(true);
    this.saveError = null;
    const val = this.form.getRawValue();
    const targetBankId = this.isGlobalMode ? this.resolvedBank?.id : this.bankId;

    const req = this.editing
      ? this.http.patch(`/number-ranges/${this.editing.id}`, val)
      : this.http.post('/number-ranges', { ...val, bankId: targetBankId });

    req.pipe(takeUntil(this.destroy$), finalize(() => { this.saving.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('NUMBER_RANGES.TOASTS.SAVED_TITLE'), detail: this.translate.instant('NUMBER_RANGES.TOASTS.SAVED') });
          this.showDialog = false;
          this.loadRanges();
        },
        error: (err) => {
          const msg = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.saveError = msg ?? this.translate.instant('NUMBER_RANGES.TOASTS.FAILED');
          this.cdr.detectChanges();
        },
      });
  }

  pendingStatusToggle: any = null;
  showStatusConfirm = false;
  isTogglingStatus = false;

  toggleStatus(r: any) {
    this.pendingStatusToggle = r;
    this.showStatusConfirm = true;
  }

  cancelStatusToggle() {
    this.showStatusConfirm = false;
    this.pendingStatusToggle = null;
  }

  confirmStatusToggle() {
    const r = this.pendingStatusToggle;
    if (!r) return;
    this.isTogglingStatus = true;
    this.http.patch(`/number-ranges/${r.id}/status`, { isActive: !r.isActive })
      .pipe(takeUntil(this.destroy$), finalize(() => {
        this.isTogglingStatus = false;
        this.showStatusConfirm = false;
        this.pendingStatusToggle = null;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: () => {
          r.isActive = !r.isActive;
          this.messageService.add({ severity: 'success', summary: this.translate.instant('NUMBER_RANGES.TOASTS.UPDATED'), detail: this.translate.instant(r.isActive ? 'NUMBER_RANGES.TOASTS.ACTIVATED' : 'NUMBER_RANGES.TOASTS.SUSPENDED') });
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('NUMBER_RANGES.TOASTS.OPERATION_FAILED') }),
      });
  }

  getTypeLabel(type: string): string {
    return SEQUENCE_TYPES.find(t => t.value === type)?.label ?? type;
  }

  getProgress(r: any): number {
    const total = r.endNumber - r.startNumber;
    if (total <= 0) return 100;
    const used = r.currentNumber - r.startNumber;
    return Math.min(100, Math.round((used / total) * 100));
  }

  getSampleOutput(r: any): string {
    const num = String(r.currentNumber).padStart(r.padding ?? 6, '0');
    const sep = r.separator ?? '';
    return r.prefix ? `${r.prefix}${sep}${num}` : num;
  }

  previewOutput(): string {
    const val = this.form.getRawValue();
    const num = String(val.startNumber ?? 1000).padStart(val.padding ?? 6, '0');
    const sep = val.separator ?? '';
    return val.prefix ? `${val.prefix?.toUpperCase()}${sep}${num}` : num;
  }

  isInvalid(f: string) {
    const c = this.form.get(f);
    return !!(c?.invalid && (c.dirty || c.touched));
  }

  errorMsg(f: string, label: string) { return getFieldErrorMessage(this.form.get(f), label, this.translate); }
}
