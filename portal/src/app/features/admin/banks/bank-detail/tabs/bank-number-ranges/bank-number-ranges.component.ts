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
  template: `
    <!-- Header -->
    <div class="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800 mb-5">
      <div>
        <h3 class="text-base font-bold text-slate-900 dark:text-white">{{ isGlobalMode ? 'Manage Number Ranges' : 'Number Range Sequences' }}</h3>
        <p class="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          {{ isGlobalMode
            ? 'Configure ID generation sequences across every bank.'
            : bankScopedSubtitle }}
        </p>
      </div>
      <div class="flex items-center gap-2">
        <ng-container *appHasPermission="['number-ranges', 'create']">
          <button *ngIf="!isGlobalMode" type="button"
                  (click)="bootstrapDefaults()" [disabled]="bootstrapping()"
                  title="Create any of the standard sequences (Customer, Branch, Loan, Loan Account, Savings) this bank is still missing, with sensible default prefixes and ranges."
                  class="btn-secondary px-4 py-2 text-sm gap-2">
            <i class="pi text-xs" [class.pi-bolt]="!bootstrapping()" [class.pi-spinner]="bootstrapping()" [class.pi-spin]="bootstrapping()"></i>
            {{ bootstrapping() ? 'Generating...' : 'Auto-Generate Defaults' }}
          </button>
        </ng-container>
        <button *appHasPermission="['number-ranges', 'create']"
                (click)="openDialog()" class="btn-primary px-4 py-2 text-sm gap-2">
          <i class="pi pi-plus text-xs"></i> Add Sequence
        </button>
      </div>
    </div>

    <app-loading-skeleton *ngIf="loading()" [lines]="5"></app-loading-skeleton>

    <app-empty-state *ngIf="!loading() && ranges().length === 0"
                     icon="pi-hashtag"
                     title="No Sequences Configured"
                     message="Set up number ranges so this bank's branches can generate formatted IDs for customers, loans, and accounts.">
    </app-empty-state>

    <!-- Sequence cards grid -->
    <div *ngIf="!loading() && ranges().length > 0"
         class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">

      <div *ngFor="let r of ranges()"
           class="card p-5 flex flex-col gap-4 hover:shadow-card-md transition-shadow">

        <!-- Card header -->
        <div class="flex items-start justify-between">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-xl bg-primary-50 dark:bg-primary-900/30 flex items-center justify-center">
              <i class="pi pi-hashtag text-primary-600 dark:text-primary-400"></i>
            </div>
            <div>
              <p class="text-sm font-bold text-slate-900 dark:text-white">{{ getTypeLabel(r.type) }}</p>
              <p class="text-[11px] font-mono text-slate-400 dark:text-slate-500">{{ r.type }}</p>
              <span *ngIf="isGlobalMode" class="badge badge-blue text-[9px] mt-1">
                <i class="pi pi-building-columns text-[8px] mr-1"></i>{{ r.bank?.name || '—' }}
              </span>
            </div>
          </div>
          <div class="flex items-center gap-1">
            <app-status-badge *ngIf="r.isExhausted"
                              status="rejected" label="Exhausted"></app-status-badge>
            <app-status-badge *ngIf="!r.isExhausted"
                              [status]="r.isActive ? 'active' : 'inactive'"
                              [label]="r.isActive ? 'COMMON.ACTIVE' : 'COMMON.INACTIVE'">
            </app-status-badge>
          </div>
        </div>

        <!-- Progress bar -->
        <div>
          <div class="flex justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1.5">
            <span>Progress</span>
            <span class="font-mono">{{ r.currentNumber }} / {{ r.endNumber }}</span>
          </div>
          <div class="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div class="h-full rounded-full transition-all duration-500"
                 [style.width]="getProgress(r) + '%'"
                 [class.bg-emerald-500]="getProgress(r) < 70"
                 [class.bg-amber-500]="getProgress(r) >= 70 && getProgress(r) < 90"
                 [class.bg-red-500]="getProgress(r) >= 90">
            </div>
          </div>
          <p class="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
            {{ getProgress(r) }}% used · {{ r.endNumber - r.currentNumber }} remaining
          </p>
        </div>

        <!-- Format preview -->
        <div class="bg-slate-50 dark:bg-slate-800/50 rounded-xl px-3 py-2.5 flex items-center justify-between">
          <span class="text-[11px] text-slate-500 dark:text-slate-400">Sample Output</span>
          <span class="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
            {{ getSampleOutput(r) }}
          </span>
        </div>

        <!-- Actions -->
        <div class="flex items-center justify-end gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
          <button *appHasPermission="['number-ranges', 'update']"
                  (click)="openDialog(r)"
                  class="btn-ghost btn-icon w-8 h-8 rounded-lg text-slate-400 hover:text-primary-600 hover:bg-primary-50 dark:hover:bg-primary-900/20">
            <i class="pi pi-pencil text-sm"></i>
          </button>
          <button *appHasPermission="['number-ranges', 'update']"
                  (click)="toggleStatus(r)"
                  [title]="r.isActive ? 'Suspend sequence' : 'Activate sequence'"
                  class="btn-ghost btn-icon w-8 h-8 rounded-lg text-slate-400"
                  [class.hover:text-red-500]="r.isActive"
                  [class.hover:text-emerald-500]="!r.isActive">
            <i class="pi text-sm" [class.pi-pause-circle]="r.isActive" [class.pi-play-circle]="!r.isActive"></i>
          </button>
        </div>
      </div>
    </div>

    <!-- Create / Edit Dialog -->
    <p-dialog [(visible)]="showDialog" [modal]="true" appendTo="body" position="center"
              [style]="{ width: '520px' }" [showHeader]="false" contentStyleClass="p-0 bg-transparent">
      <div class="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden animate-scale-in">

        <div class="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/30">
          <div class="flex items-center gap-3">
            <div class="w-9 h-9 rounded-xl bg-primary-50 dark:bg-primary-900/30 flex items-center justify-center">
              <i class="pi pi-hashtag text-primary-600 dark:text-primary-400"></i>
            </div>
            <h3 class="font-bold text-slate-900 dark:text-white text-base">
              {{ editing ? 'Edit Sequence' : 'New Number Sequence' }}
            </h3>
          </div>
          <button (click)="showDialog = false"
                  class="btn-icon w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700">
            <i class="pi pi-times text-sm"></i>
          </button>
        </div>

        <form [formGroup]="form" (ngSubmit)="save()" class="p-6 space-y-4 max-h-[70vh] overflow-y-auto modal-scrollbar">

          <!-- Inline error banner -->
          <div *ngIf="saveError" class="flex items-start gap-2 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/40 rounded-xl px-3.5 py-2.5 text-sm text-red-700 dark:text-red-400">
            <i class="pi pi-exclamation-circle text-xs mt-0.5 shrink-0"></i>
            <span>{{ saveError }}</span>
          </div>

          <!-- Bank scope (global "Manage Number Ranges" mode only) -->
          <div *ngIf="isGlobalMode" class="rounded-2xl border border-slate-200 dark:border-slate-700
                      bg-slate-50 dark:bg-slate-800/40 p-4 space-y-3">
            <p class="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest flex items-center gap-1.5">
              <i class="pi pi-sitemap text-[10px]"></i> Sequence Scope (Bank)
            </p>

            <div class="form-group bank-autocomplete">
              <label>
                Bank
                <span *ngIf="bankFieldLocked && editing" class="text-[10px] font-bold text-primary-600 ml-1">
                  <i class="pi pi-lock text-[9px]"></i> Locked after creation
                </span>
                <span *ngIf="bankFieldLocked && !editing" class="text-[10px] font-bold text-primary-600 ml-1">
                  <i class="pi pi-lock text-[9px]"></i> Auto-filled — your bank
                </span>
              </label>

              <div class="relative">
                <div class="input-icon-wrap">
                  <i class="pi"
                     [class.pi-building-columns]="!resolvedBank"
                     [class.pi-check-circle]="!!resolvedBank"
                     [class.text-emerald-500]="!!resolvedBank"></i>
                  <input type="text"
                         [(ngModel)]="bankQuery"
                         [ngModelOptions]="{ standalone: true }"
                         (ngModelChange)="!bankFieldLocked && onBankQueryChange($event)"
                         (focus)="!bankFieldLocked && resolvedBank === null && (showBankDropdown = bankSuggestions.length > 0)"
                         (blur)="onBankBlur()"
                         [readonly]="bankFieldLocked"
                         placeholder="Search bank..."
                         autocomplete="off"
                         [style.padding-right.rem]="resolvedBank && !bankFieldLocked ? 2 : null"
                         [class.border-emerald-400]="!!resolvedBank"
                         [class.bg-emerald-50]="!!resolvedBank"
                         [class.dark:bg-emerald-900\/20]="!!resolvedBank"
                         [class.cursor-not-allowed]="bankFieldLocked"
                         [class.opacity-80]="bankFieldLocked" />
                  <i *ngIf="isSearchingBank"
                     class="pi pi-spinner pi-spin text-xs text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"></i>
                </div>

                <button *ngIf="!bankFieldLocked && resolvedBank"
                        type="button" (click)="clearBank()"
                        class="absolute right-3 top-1/2 -translate-y-1/2 z-10
                               text-red-400 hover:text-red-600 focus:outline-none">
                  <i class="pi pi-times-circle text-sm"></i>
                </button>

                <!-- Bank suggestions dropdown -->
                <div *ngIf="!bankFieldLocked && showBankDropdown && (bankSuggestions.length > 0 || isSearchingBank)"
                     class="absolute top-full left-0 right-0 mt-1 z-50
                            bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700
                            shadow-xl overflow-hidden">
                  <div *ngIf="isSearchingBank && bankSuggestions.length === 0"
                       class="flex items-center gap-2 px-4 py-3 text-sm text-slate-400">
                    <i class="pi pi-spinner pi-spin text-xs"></i> Searching...
                  </div>
                  <button *ngFor="let b of bankSuggestions" type="button"
                          (mousedown)="selectBank(b)"
                          class="w-full flex items-center gap-3 px-4 py-2.5 text-left
                                 hover:bg-primary-50 dark:hover:bg-primary-900/20
                                 border-b border-slate-100 dark:border-slate-800 last:border-0 transition-colors">
                    <div class="w-7 h-7 rounded-lg bg-gradient-to-br from-primary-500 to-indigo-600
                                text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                      {{ b.name?.slice(0,2)?.toUpperCase() }}
                    </div>
                    <div class="flex-1 min-w-0">
                      <p class="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{{ b.name }}</p>
                      <p class="text-[10px] text-slate-400 font-mono">{{ b.ifscPrefix }}</p>
                    </div>
                    <span *ngIf="b.isActive"  class="badge badge-green text-[9px]">Active</span>
                    <span *ngIf="!b.isActive" class="badge badge-gray text-[9px]">Inactive</span>
                  </button>
                  <div *ngIf="!isSearchingBank && bankSuggestions.length === 0"
                       class="px-4 py-3 text-sm text-slate-400 text-center">No banks found.</div>
                </div>
              </div>
            </div>
          </div>

          <!-- Type -->
          <div class="form-group">
            <label>Sequence Type <span class="text-red-500">*</span></label>
            <select formControlName="type" [class.border-red-400]="isInvalid('type')"
                    [attr.disabled]="editing ? true : null">
              <option value="">Select type...</option>
              <optgroup label="Core Sequences">
                <option *ngFor="let t of coreSequenceTypes" [value]="t.value">{{ t.label }}</option>
              </optgroup>
              <optgroup label="Per Account-Type Sequences (optional)">
                <option *ngFor="let t of accountTypeSequenceTypes" [value]="t.value">{{ t.label }}</option>
              </optgroup>
            </select>
            <p *ngIf="isInvalid('type')" class="text-xs text-red-500 mt-1 flex items-center gap-1">
              <i class="pi pi-exclamation-circle text-[10px]"></i>{{ errorMsg('type', 'Sequence Type') }}
            </p>
            <p *ngIf="editing" class="text-[11px] text-amber-600 dark:text-amber-400 mt-1 flex items-center gap-1">
              <i class="pi pi-info-circle text-[10px]"></i>Type cannot be changed after creation.
            </p>
          </div>

          <!-- Prefix + Separator -->
          <div class="grid grid-cols-2 gap-4">
            <div class="form-group">
              <label>Prefix <span class="text-slate-400 font-normal text-[10px] ml-1">(Optional)</span></label>
              <input type="text" formControlName="prefix" placeholder="CUS, LOAN, ACC..."
                     style="text-transform:uppercase" maxlength="10" />
              <p class="text-[11px] text-slate-400 mt-1">Prepended to every generated ID.</p>
            </div>
            <div class="form-group">
              <label>Separator <span class="text-slate-400 font-normal text-[10px] ml-1">(Optional)</span></label>
              <input type="text" formControlName="separator" placeholder="-" maxlength="5" />
              <p class="text-[11px] text-slate-400 mt-1">Between prefix and number (e.g. -)</p>
            </div>
          </div>

          <!-- Start + End + Padding -->
          <div class="grid grid-cols-3 gap-3">
            <div class="form-group">
              <label>Start Number <span class="text-red-500">*</span></label>
              <input type="number" formControlName="startNumber" min="1"
                     [class.border-red-400]="isInvalid('startNumber')" />
              <p *ngIf="isInvalid('startNumber')" class="text-xs text-red-500 mt-1">{{ errorMsg('startNumber', 'Start Number') }}</p>
            </div>
            <div class="form-group">
              <label>End Number <span class="text-red-500">*</span></label>
              <input type="number" formControlName="endNumber" min="1"
                     [class.border-red-400]="isInvalid('endNumber')" />
              <p *ngIf="isInvalid('endNumber')" class="text-xs text-red-500 mt-1">{{ errorMsg('endNumber', 'End Number') }}</p>
            </div>
            <div class="form-group">
              <label>Zero Padding</label>
              <input type="number" formControlName="padding" min="1" max="12" />
              <p class="text-[11px] text-slate-400 mt-1">e.g. 6 → 000001</p>
            </div>
          </div>

          <!-- Live preview -->
          <div class="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 flex items-center justify-between">
            <span class="text-xs text-slate-500 dark:text-slate-400">Preview</span>
            <span class="font-mono text-base font-bold text-primary-600 dark:text-primary-400">
              {{ previewOutput() }}
            </span>
          </div>

          <div class="flex justify-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" (click)="showDialog = false" class="btn-secondary px-4 py-2 text-sm">Cancel</button>
            <button type="submit" [disabled]="saving()" class="btn-primary px-5 py-2 text-sm gap-2">
              <i *ngIf="saving()" class="pi pi-spin pi-spinner text-xs"></i>
              <i *ngIf="!saving()" class="pi pi-check text-xs"></i>
              {{ saving() ? 'Saving...' : 'Save Sequence' }}
            </button>
          </div>
        </form>
      </div>
    </p-dialog>

    <app-confirm-modal
      [visible]="showStatusConfirm"
      [isProcessing]="isTogglingStatus"
      [title]="pendingStatusToggle?.isActive ? 'Suspend Sequence?' : 'Activate Sequence?'"
      [confirmText]="pendingStatusToggle?.isActive ? 'Yes, Suspend' : 'Yes, Activate'"
      processingText="Updating..."
      (confirm)="confirmStatusToggle()"
      (visibleChange)="cancelStatusToggle()">
      Are you sure you want to {{ pendingStatusToggle?.isActive ? 'suspend' : 'activate' }} the <strong>{{ getTypeLabel(pendingStatusToggle?.type) }}</strong> sequence?
    </app-confirm-modal>
  `,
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
