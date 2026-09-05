import { Component, Input, OnInit, OnChanges, SimpleChanges, OnDestroy, inject, signal, ChangeDetectorRef } from '@angular/core';
import { scrollToFirstInvalidField } from '../../../../../../core/utils/form-scroll.util';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HttpClient } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';

import { StatusBadgeComponent } from '../../../../../../shared/components/ui/status-badge/status-badge.component';
import { EmptyStateComponent } from '../../../../../../shared/components/ui/empty-state/empty-state.component';
import { LoadingSkeletonComponent } from '../../../../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { HasPermissionDirective } from '../../../../../../shared/directives/has-permission.directive';
import { ConfirmModalComponent } from '../../../../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { AuthService } from '../../../../../auth/auth.service';
import { getFieldErrorMessage } from '../../../../../../shared/utils/validation.util';
import { GlobalSettingsService } from '../../../../../../core/services/global-settings.service';
import { ButtonComponent } from '../../../../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../../../../shared/components/ui/modal-shell/modal-shell.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../../../../shared/components/ui/search-select/search-select.component';

// Every type here corresponds to an actual `getNextNumber(bankId, type)` call
// site in the API — kept in sync manually since number-range "type" is a free
// string, not a shared enum between frontend/backend. Transaction references
// were deliberately moved OFF number ranges (see reference-generator.util.ts,
// generateReference()) to avoid a hot-row lock on high-volume postings, so
// there is intentionally no TRANSACTION/INVOICE option here — configuring
// one would do nothing.
const CORE_SEQUENCE_TYPES = [
  { value: 'CUSTOMER',     label: 'NUMBER_RANGES.TYPES.CUSTOMER' },
  { value: 'BRANCH',       label: 'NUMBER_RANGES.TYPES.BRANCH'           },
  { value: 'LOAN',         label: 'NUMBER_RANGES.TYPES.LOAN'      },
  { value: 'LOAN_ACCOUNT', label: 'NUMBER_RANGES.TYPES.LOAN_ACCOUNT' },
  { value: 'SAVINGS',      label: 'NUMBER_RANGES.TYPES.SAVINGS' },
];

// Optional, finer-grained sequences — accounts.service.ts tries
// `ACCOUNT_<accountType>` first and only falls back to the generic SAVINGS
// range (then a timestamp) if a bank hasn't configured one. Configuring
// these is never required, only for banks that want distinct numbering per
// account type (e.g. Current accounts numbered separately from Savings).
const ACCOUNT_TYPE_SEQUENCE_TYPES = [
  { value: 'ACCOUNT_SAVINGS',           label: 'NUMBER_RANGES.TYPES.ACCOUNT_SAVINGS'              },
  { value: 'ACCOUNT_SAVINGS_BASIC',     label: 'NUMBER_RANGES.TYPES.ACCOUNT_SAVINGS_BASIC'},
  { value: 'ACCOUNT_CURRENT',           label: 'NUMBER_RANGES.TYPES.ACCOUNT_CURRENT'              },
  { value: 'ACCOUNT_FIXED_DEPOSIT',     label: 'NUMBER_RANGES.TYPES.ACCOUNT_FIXED_DEPOSIT'        },
  { value: 'ACCOUNT_RECURRING_DEPOSIT', label: 'NUMBER_RANGES.TYPES.ACCOUNT_RECURRING_DEPOSIT'    },
  { value: 'ACCOUNT_NRE_SAVINGS',       label: 'NUMBER_RANGES.TYPES.ACCOUNT_NRE_SAVINGS'          },
  { value: 'ACCOUNT_NRO_SAVINGS',       label: 'NUMBER_RANGES.TYPES.ACCOUNT_NRO_SAVINGS'          },
  { value: 'ACCOUNT_CASH_CREDIT',       label: 'NUMBER_RANGES.TYPES.ACCOUNT_CASH_CREDIT'          },
  { value: 'ACCOUNT_OVERDRAFT',         label: 'NUMBER_RANGES.TYPES.ACCOUNT_OVERDRAFT'            },
  { value: 'ACCOUNT_HOME_LOAN',         label: 'NUMBER_RANGES.TYPES.ACCOUNT_HOME_LOAN'            },
  { value: 'ACCOUNT_PERSONAL_LOAN',     label: 'NUMBER_RANGES.TYPES.ACCOUNT_PERSONAL_LOAN'        },
  { value: 'ACCOUNT_AUTO_LOAN',         label: 'NUMBER_RANGES.TYPES.ACCOUNT_AUTO_LOAN'            },
  { value: 'ACCOUNT_GOLD_LOAN',         label: 'NUMBER_RANGES.TYPES.ACCOUNT_GOLD_LOAN'            },
  { value: 'ACCOUNT_EDUCATION_LOAN',    label: 'NUMBER_RANGES.TYPES.ACCOUNT_EDUCATION_LOAN'       },
];

const SEQUENCE_TYPES = [...CORE_SEQUENCE_TYPES, ...ACCOUNT_TYPE_SEQUENCE_TYPES];

@Component({
  selector: 'app-bank-number-ranges',
  standalone: true,
  imports: [
    CommonModule, FormsModule, ReactiveFormsModule, TranslateModule,
    StatusBadgeComponent, EmptyStateComponent, LoadingSkeletonComponent, HasPermissionDirective,
    ConfirmModalComponent, ButtonComponent, ModalShellComponent, SearchSelectComponent,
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

  /** Which bank the "Auto Generate" button targets — the bank-detail tab
   * (@Input bankId always set) or, in global mode, the logged-in Bank
   * Admin's own bank. Was previously wired to `this.bankId` alone, which
   * meant the button silently never showed at all for a Bank Admin who
   * reached this same component via the standalone /number-ranges page
   * (their most direct path via the sidebar) rather than through a
   * specific bank's detail tab — null here for a Platform Owner, who has
   * no single bank in mind on this page. */
  get bootstrapTargetBankId(): string | null {
    return this.bankId || (this.isGlobalMode ? this.currentUserBankId : null);
  }

  bankScopedSubtitle = '';

  private http = inject(HttpClient);
  private fb   = inject(FormBuilder);
  private cdr  = inject(ChangeDetectorRef);
  private messageService = inject(MessageService);
  private globalSettings = inject(GlobalSettingsService);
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

  /** The logged-in user's own bank — null for a platform user (Platform Owner). */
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
  get sequenceTypeOptions(): SearchSelectOption[] {
    return [
      ...this.coreSequenceTypes.map((t) => ({
        value: t.value, label: this.translate.instant(t.label), sublabel: this.translate.instant('NUMBER_RANGES.CORE_SEQUENCES'),
      })),
      ...this.accountTypeSequenceTypes.map((t) => ({
        value: t.value, label: this.translate.instant(t.label), sublabel: this.translate.instant('NUMBER_RANGES.PER_ACCOUNT_TYPE_SEQUENCES'),
      })),
    ];
  }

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
    this.bankScopedSubtitle = this.translate.instant('NUMBER_RANGES.SUBTITLE_BANK_SCOPED');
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
    const limit = this.globalSettings.getSearchSuggestionsLimit();
    this.http.get<any>(`/banks?search=${encodeURIComponent(q)}&limit=${limit}&offset=0`)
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
        // Platform-scoped viewer with no active support-access grant for
        // this bank — see the identical note in bank-users.component.ts.
        error: (err) => {
          this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') });
        },
      });
  }

  bootstrapDefaults() {
    const bankId = this.bootstrapTargetBankId;
    if (!bankId || this.bootstrapping()) return;
    this.bootstrapping.set(true);
    this.http.post<any>('/number-ranges/bootstrap', { bankId })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.bootstrapping.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          const createdCount = res.data?.created?.length ?? 0;
          this.messageService.add({
            severity: createdCount > 0 ? 'success' : 'info',
            summary: this.translate.instant(createdCount > 0 ? 'NUMBER_RANGES.DEFAULTS_CREATED_TITLE' : 'NUMBER_RANGES.ALREADY_CONFIGURED_TITLE'),
            detail: res.message,
          });
          if (createdCount > 0) this.loadRanges();
        },
        error: (err) => this.messageService.add({
          severity: 'error',
          summary: this.translate.instant('COMMON.ERROR'),
          detail: err?.error?.message || this.translate.instant('NUMBER_RANGES.DEFAULTS_FAILED'),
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
      this.saveError = this.translate.instant('NUMBER_RANGES.SELECT_BANK_ERROR');
      this.cdr.detectChanges();
      return;
    }
    this.saving.set(true);
    this.saveError = null;
    const val = this.form.getRawValue();
    const targetBankId = this.isGlobalMode ? this.resolvedBank?.id : this.bankId;

    // `type` is immutable after creation (disabled on the form while editing,
    // but getRawValue() still includes disabled controls) — the API's
    // UpdateNumberRangeDto deliberately never declares it, so it must never
    // be sent on an edit or the global forbidNonWhitelisted ValidationPipe
    // rejects the whole request outright.
    const { type, ...editableVal } = val;
    const req = this.editing
      ? this.http.patch(`/number-ranges/${this.editing.id}`, editableVal)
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
    const key = SEQUENCE_TYPES.find(t => t.value === type)?.label;
    return key ? this.translate.instant(key) : type;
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

  errorMsg(f: string, labelKey: string) { return getFieldErrorMessage(this.form.get(f), this.translate.instant(labelKey), this.translate); }
}
