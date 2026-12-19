import { scrollToFirstInvalidField } from '../../../../../core/utils/form-scroll.util';
import { writeListFilters } from '../../../../../core/utils/list-filter-sync.util';
import {
  Component, OnInit, OnDestroy, inject,
  ChangeDetectorRef, ChangeDetectionStrategy, ViewChild
} from '@angular/core';
import { HttpParams } from '@angular/common/http';
import { ReportDownloadMenuComponent, DocumentTarget } from '../../../../../shared/components/ui/report-download-menu/report-download-menu.component';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule, FormsModule } from '@angular/forms';
import { MessageService } from 'primeng/api';
import { Subject, interval } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { AppValidators } from '../../../../../core/utils/app-validators.util';
import { notFutureDateValidator, todayIsoDate } from '../../../../../core/utils/date-validators.util';
import { DROPDOWN_OPTIONS } from '../../../../../shared/constants/dropdown-options.constant';
import { ReferenceListService, DropdownOption } from '../../../../../core/services/reference-list.service';
import { GeographyService } from '../../../../../shared/services/geography.service';
import { MasterDataService } from '../../../../../shared/services/master-data.service';
import { Country, State, Town, Taluk, Village } from '../../../../../shared/models/geography.model';

import { DialogModule }      from 'primeng/dialog';
import { InputSwitchModule } from 'primeng/inputswitch';
import { HasPermissionDirective } from '../../../../../shared/directives/has-permission.directive';
import { CustomerAccountsComponent } from './tabs/customer-accounts/customer-accounts.component';
import { CustomerTransactionsComponent } from './tabs/customer-transactions/customer-transactions.component';
import { AuthService } from '../../../../auth/auth.service';
import { RealtimeService } from '../../../../../core/services/realtime.service';
import { BackButtonComponent } from '../../../../../shared/components/ui/back-button/back-button.component';
import { AttachmentPickerComponent } from '../../../../../shared/components/attachment-picker/attachment-picker.component';
import { UploadedAttachment } from '../../../../../shared/models/attachment.model';
import { DigitsOnlyDirective } from '../../../../../shared/directives/digits-only.directive';
import { CUSTOMER_FIELD_LABEL_KEYS } from '../../../../../shared/utils/customer-field-labels.util';
import { getFieldErrorMessage } from '../../../../../shared/utils/validation.util';
import { RecordLockService } from '../../../../../shared/services/record-lock.service';
import { CopyButtonComponent } from '../../../../../shared/components/ui/copy-button/copy-button.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../../../shared/components/ui/search-select/search-select.component';
import { CustomFieldsService } from '../../../../../shared/services/custom-fields.service';
import { CustomFieldDefinition } from '../../../../../shared/models/custom-field.model';
import { AuditTrailComponent } from '../../../../../shared/components/ui/audit-trail/audit-trail.component';
import { ButtonComponent } from '../../../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../../../shared/components/ui/modal-shell/modal-shell.component';
import { LocalizedNamePipe } from '../../../../../shared/pipes/localized-name.pipe';
import { LocalizedTextPipe } from '../../../../../shared/pipes/localized-text.pipe';
import { ChangeHistoryModalComponent } from '../../../../../shared/components/modals/change-history-modal/change-history-modal.component';
import { TranslitPreviewComponent } from '../../../../../shared/components/ui/translit-preview/translit-preview.component';
import { TransliterationService } from '../../../../../core/services/transliteration.service';
import {
  collectLocalizedNames,
} from '../../../../../shared/utils/transliterable-form.util';

import { SecureDocOpenDirective, SecureDocSrcDirective } from '../../../../../shared/directives/secure-doc.directive';

@Component({
  selector: 'app-customer-detail',
  standalone: true,
  imports: [SecureDocOpenDirective, SecureDocSrcDirective, 
    CommonModule, ReactiveFormsModule, FormsModule, TranslateModule,
    DialogModule, InputSwitchModule, HasPermissionDirective,
    CustomerAccountsComponent, CustomerTransactionsComponent, BackButtonComponent, AttachmentPickerComponent,
    DigitsOnlyDirective, CopyButtonComponent, SearchSelectComponent, AuditTrailComponent,
    ButtonComponent, ModalShellComponent, ChangeHistoryModalComponent, ReportDownloadMenuComponent,
    TranslitPreviewComponent, LocalizedNamePipe, LocalizedTextPipe,
  ],
  templateUrl: './customer-detail.component.html',
  changeDetection: ChangeDetectionStrategy.Default,
})
export class CustomerDetailComponent implements OnInit, OnDestroy {
  /** The Transactions tab, when open — its filters shape the transaction-list preview. */
  @ViewChild('txnTab') txnTab?: CustomerTransactionsComponent;

  get customerTxnExportUrl(): string {
    return `/banks/${this.bankId}/branches/${this.branchId}/customers/${this.customerId}/transactions/export`;
  }

  private _customerDocTarget: DocumentTarget | null = null;
  get customerDocTarget(): DocumentTarget | null {
    if (!this.bankId || !this.customerId) return null;
    if (!this._customerDocTarget || this._customerDocTarget.customerId !== this.customerId) {
      this._customerDocTarget = { bankId: this.bankId, customerId: this.customerId };
    }
    return this._customerDocTarget;
  }

  customerTxnParams = (): HttpParams => this.txnTab?.buildExportParams() ?? new HttpParams();

  private route   = inject(ActivatedRoute);
  private router  = inject(Router);
  private http    = inject(HttpClient);
  private fb      = inject(FormBuilder);
  private msg     = inject(MessageService);
  private translate = inject(TranslateService);
  private cdr     = inject(ChangeDetectorRef);
  private geoSvc  = inject(GeographyService);
  private masterSvc = inject(MasterDataService);
  private authService = inject(AuthService);
  private realtimeService = inject(RealtimeService);
  public  translit = inject(TransliterationService);
  private recordLockService = inject(RecordLockService);
  private referenceListSvc = inject(ReferenceListService);
  private customFieldsSvc = inject(CustomFieldsService);
  private destroy$ = new Subject<void>();

  public bankId!: string;
  public branchId!: string;
  public customerId!: string;
  // Gates which of the two KYC-documents blocks renders — the editable
  // picker (thumbnails + remove buttons) for whoever can update the
  // customer, or a plain read-only list for viewers. Rendering both at once
  // duplicated every document with only one of the two copies removable.
  public readonly canEditDocuments = this.authService.hasPermission('customers', 'update');
  // A branch-scoped viewer has no business browsing the platform Banks/Bank-Details
  // hierarchy, even though this component is shared with the bank-admin path.
  public viewerIsBranchScoped = false;

  /** Mirrors every *appHasPermission gate inside the top-right action row
   * (Edit/Cancel/Save, Suspend/Activate, Delete) — a viewer who fails all
   * of them would otherwise still render the row's empty flex container.
   * Used to *ngIf the whole row away instead, same pattern as
   * AccountDetailComponent.hasRowActions. */
  public get hasRowActions(): boolean {
    if (!this.customer) return false;
    return this.authService.hasPermission('customers', 'update') || this.authService.hasPermission('customers', 'delete');
  }

  public branchName    = 'Branch';
  public customer: any = null;
  public isLoading     = true;
  public isUpdatingStatus = false;
  public isSaving      = false;
  public isDeleting    = false;
  public isEditing     = false;
  public showChangeHistory = false;

  /** Already-translated field-key → label map for the shared change-history
   * modal — see that component's own doc comment on why it stays
   * caller-supplied rather than hardcoded there. */
  public get changeHistoryFieldLabels(): Record<string, string> {
    const keys = ['firstName', 'lastName', 'phoneNumber', 'email', 'addressLine1', 'addressLine2', 'city', 'state', 'customerCategory', 'isActive', 'isBlacklisted', 'isLocked', 'kycStatus', 'kycRejectionReason'];
    const map: Record<string, string> = {};
    for (const k of keys) {
      const key = 'CUSTOMER_DETAIL.CHANGE_LOG.FIELDS.' + k;
      const translated = this.translate.instant(key);
      if (translated !== key) map[k] = translated;
    }
    return map;
  }
  public showDeleteModal = false;
  public activeTab     = 'profile';

  public readonly customerTabs = [
    { id: 'profile',      label: 'CUSTOMER_DETAIL.TABS.PROFILE',      icon: 'pi-id-card'  },
    { id: 'accounts',     label: 'CUSTOMER_DETAIL.TABS.ACCOUNTS',     icon: 'pi-wallet'   },
    { id: 'loans',        label: 'CUSTOMER_DETAIL.TABS.LOANS',        icon: 'pi-file'     },
    { id: 'transactions', label: 'CUSTOMER_DETAIL.TABS.TRANSACTIONS', icon: 'pi-list'     },
  ];

  // ── Static dropdowns ──────────────────────────────────────────────────────
  /**
   * Title options with their labels resolved for the current language.
   *
   * A getter, not a field: translate.instant() in a field initializer runs
   * before the language files have loaded and freezes the English strings in
   * place for the life of the component.
   */
  public get titles(): SearchSelectOption[] {
    return DROPDOWN_OPTIONS.TITLES.map((t) => ({
      value: t.value,
      label: this.translate.instant(t.label),
    }));
  }
  public countryCodes    = DROPDOWN_OPTIONS.COUNTRY_CODES;
  // Bound to the Date of Birth input's [max] — see the onboarding modal's
  // identical field for why.
  public readonly maxDob = todayIsoDate();
  // Platform-managed (Reference Data > GENDER/MARITAL_STATUS/CUSTOMER_CATEGORY).
  public genders: DropdownOption[] = [];
  public maritalStatuses: DropdownOption[] = [];
  public categories: DropdownOption[] = [];

  // ── Custom fields (bank-defined, see custom-fields module) ─────────────────
  // Definitions only drive VIEW-mode labels/value formatting here — editing
  // custom fields still requires re-onboarding or a dedicated editor; the
  // onboard modal is the only place that currently builds the dynamic form.
  public customFieldDefs: CustomFieldDefinition[] = [];
  public get hasCustomFields(): boolean { return this.customFieldDefs.length > 0; }

  // ── Dynamic from API ─────────────────────────────────────────────────────
  public documentTypes: any[]  = [];
  public countries:  Country[] = [];
  public states:     State[]   = [];
  public towns:      Town[]    = [];
  public taluks:     Taluk[]   = [];
  public villages:   Village[] = [];
  public isLoadingDocs     = false;
  public isLoadingCountries = false;
  public isLoadingStates    = false;
  public isLoadingTowns     = false;
  public isLoadingVillages  = false;
  public isLoadingTaluks    = false;
  public get countryOptions(): SearchSelectOption[] {
    return this.countries.map((c) => ({ value: c.code, label: `${c.flag} ${c.name}` }));
  }
  public get stateOptions(): SearchSelectOption[] {
    return this.states.map((s) => ({ value: s.id, label: s.name }));
  }
  public get townOptions(): SearchSelectOption[] {
    return this.towns.map((t) => ({ value: t.id, label: t.name }));
  }
  public get talukOptions(): SearchSelectOption[] {
    return this.taluks.map((t) => ({ value: t.id, label: t.name }));
  }
  public get villageOptions(): SearchSelectOption[] {
    return this.villages.map((v) => ({ value: v.id, label: v.name }));
  }

  public selectedDocPlaceholder = '';

  /** Drives the persistent header's title size, matching bank-detail/
   * branch-detail/user-detail's own compact/standard responsiveness — see
   * AuthService.dashboardLayout$. */
  public currentLayout: string = 'standard';

  // ── Edit form ─────────────────────────────────────────────────────────────
  public editForm!: FormGroup;

  ngOnInit() {
    this.authService.dashboardLayout$?.pipe(takeUntil(this.destroy$)).subscribe((layout) => {
      this.currentLayout = layout || 'standard';
      this.cdr.markForCheck();
    });
    this.referenceListSvc.options('GENDER').pipe(takeUntil(this.destroy$)).subscribe((o) => { this.genders = o; this.cdr.markForCheck(); });
    this.referenceListSvc.options('MARITAL_STATUS').pipe(takeUntil(this.destroy$)).subscribe((o) => { this.maritalStatuses = o; this.cdr.markForCheck(); });
    this.referenceListSvc.options('CUSTOMER_CATEGORY').pipe(takeUntil(this.destroy$)).subscribe((o) => { this.categories = o; this.cdr.markForCheck(); });
    this.customFieldsSvc.getAll('CUSTOMER').pipe(takeUntil(this.destroy$)).subscribe((defs) => { this.customFieldDefs = defs; this.cdr.markForCheck(); });

    const viewerProfile = this.authService.getUserProfile();
    this.viewerIsBranchScoped = !!viewerProfile?.branchId;

    let params: any = { ...this.route.snapshot.params };
    let parent = this.route.parent;
    while (parent) { params = { ...params, ...parent.snapshot.params }; parent = parent.parent; }

    // The branch-scoped route (/branch/customers/:customerId) has no bankId/branchId
    // path segments — branch-customers.component passes them as query params instead.
    // Fall back to the logged-in viewer's own bank/branch when those params are
    // ever missing (e.g. a stale/bookmarked link with no query string) — a
    // branch-scoped viewer only ever sees their own branch's customers anyway,
    // so this is a safe default rather than firing a request with an empty
    // bankId/branchId segment (which 404s as "banks//branches//customers/...").
    const queryParams = this.route.snapshot.queryParams;

    this.bankId     = params['bankId']     || queryParams['bankId']     || viewerProfile?.bankId   || '';
    this.branchId   = params['branchId']   || queryParams['branchId']   || viewerProfile?.branchId || '';
    this.customerId = params['customerId'] || '';

    // Lets a caller (e.g. "Back" from an account's own detail page) land
    // directly on a specific tab instead of always resetting to Profile.
    if (queryParams['tab']) this.activeTab = queryParams['tab'];

    this.initForm();
    this.loadCountries();
    this.loadDocumentTypes();

    // app-search-select has no native (change) event to bind in the template
    // — react to each control's own valueChanges instead. enterEditMode()'s
    // own name→id resolve chain patches these same controls with
    // {emitEvent:false} specifically so it doesn't double-trigger this.
    this.editForm.get('countryCode')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((code) => this.onCountryChange(code));
    this.editForm.get('stateId')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((stateId) => this.onStateChange(stateId));
    this.editForm.get('townId')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((townId) => this.onTownChange(townId));
    this.editForm.get('talukId')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((talukId) => this.onTalukChange(talukId));
    this.editForm.get('villageId')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((villageId) => this.onVillageChange(villageId));

    if (this.customerId) {
      this.fetchCustomerDetails();
      if (this.branchId) this.fetchBranchName();

      // Live: someone else (e.g. a KYC approver) acting on this exact customer
      // — verify/reject, status change — refreshes this page immediately.
      this.realtimeService.onResource('customers')
        .pipe(debounceTime(500), takeUntil(this.destroy$))
        .subscribe((event) => {
          if (!this.isEditing && event.entityId === this.customerId) this.fetchCustomerDetails();
        });

      // Keep the edit lock alive while the form stays open — comfortably
      // under RecordLockService's 10-minute expiry. One long-lived interval
      // for the component's whole lifetime (not restarted per edit session)
      // so repeated cancel/re-edit cycles never stack up duplicate timers.
      interval(180_000).pipe(takeUntil(this.destroy$)).subscribe(() => {
        if (this.isEditing) {
          this.recordLockService.heartbeat('customers', this.customerId, `${this.customer?.firstName} ${this.customer?.lastName}`.trim())
            .pipe(takeUntil(this.destroy$))
            .subscribe({ error: () => { /* a missed heartbeat is recovered by the next one; only matters if the lock actually expires */ } });
        }
      });
    } else {
      this.isLoading = false;
    }
  }

  ngOnDestroy() {
    // Best-effort release for in-SPA navigation away mid-edit — a hard
    // browser-tab close won't reach this, the lock's own TTL expiry is the
    // safety net for that case. Fired after destroy$ so it isn't itself
    // cancelled by the takeUntil(this.destroy$) on the release() call below.
    if (this.isEditing && this.customerId) {
      this.recordLockService.release('customers', this.customerId).subscribe({ error: () => {} });
    }
    this.destroy$.next();
    this.destroy$.complete();
  }

  // ── Init ─────────────────────────────────────────────────────────────────

  private initForm() {
    this.editForm = this.fb.group({
      title:            ['', Validators.required],
      firstName:        ['', [Validators.required, Validators.pattern(AppValidators.FIRST_NAME_REGEX), Validators.maxLength(100)]],
      middleName:       ['', [Validators.pattern(AppValidators.MIDDLE_NAME_REGEX), Validators.maxLength(100)]],
      lastName:         ['', [Validators.required, Validators.pattern(AppValidators.LAST_NAME_REGEX), Validators.maxLength(100)]],
      guardianName:     ['', Validators.maxLength(150)],
      dateOfBirth:      ['', [Validators.required, notFutureDateValidator()]],
      gender:           ['', Validators.required],
      maritalStatus:    ['', Validators.required],
      marriageDate:     [''],
      customerCategory: ['PUBLIC', Validators.required],
      phoneCode:        ['+91', Validators.required],
      phoneNumber:      ['', [Validators.required, Validators.pattern(AppValidators.MOBILE_REGEX)]],
      alternatePhoneNumber: ['', Validators.maxLength(20)],
      email:            ['', [Validators.pattern(AppValidators.EMAIL_REGEX), Validators.maxLength(150)]],
      addressLine1:     ['', [Validators.required, Validators.maxLength(255)]],
      addressLine2:     ['', Validators.maxLength(255)],
      countryCode:      ['', Validators.required],
      stateId:          [{ value: '', disabled: true }, Validators.required],
      townId:           [{ value: '', disabled: true }, Validators.required],
      // Optional — see the onboarding modal's identical field for why.
      talukId:          [{ value: '', disabled: true }],
      villageId:        [{ value: '', disabled: true }],
      pinCode:          ['', [Validators.required, Validators.pattern(AppValidators.POSTAL_CODE_REGEX)]],
      // Only actually editable in the template while KYC is still PENDING —
      // see CustomerEntity.autoCreateSavingsAccount/autoCreateShareAccount's
      // own doc comment for why it's inert once KYC has already been acted on.
      autoCreateSavingsAccount: [true],
      autoCreateShareAccount:   [true],
    });
  }

  private loadCountries() {
    this.isLoadingCountries = true;
    this.geoSvc.getCountries(true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingCountries = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (c) => { this.countries = c; this.cdr.detectChanges(); } });
  }

  private loadDocumentTypes() {
    this.isLoadingDocs = true;
    // Includes inactive/retired types too (unlike the onboarding picker) —
    // governmentIdType is immutable post-onboarding (see the lockedFields
    // check in customers.service.ts), so this array is only ever used here
    // to resolve an existing customer's stored code to a display name, and
    // a customer onboarded before a type was retired must still resolve.
    this.masterSvc.getDocumentTypes(false)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingDocs = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (docs) => { this.documentTypes = docs; this.cdr.detectChanges(); } });
  }

  // ── Data fetch ────────────────────────────────────────────────────────────

  public fetchCustomerDetails() {
    this.isLoading = true;
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/customers/${this.customerId}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => { this.customer = res.data || res; },
        error: (err) => {
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('CUSTOMER_DETAIL.TOASTS.LOAD_FAILED') });
          if (this.viewerIsBranchScoped) {
            this.router.navigate(['/branch/customers']);
          } else {
            this.router.navigate(['/banks', this.bankId, 'branches', this.branchId]);
          }
        },
      });
  }

  public fetchBranchName() {
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (res) => { this.branchName = res.data?.name || res?.name || 'Branch'; this.cdr.detectChanges(); } });
  }

  // ── Edit mode ─────────────────────────────────────────────────────────────

  public toggleEditMode() {
    const displayName = `${this.customer?.firstName} ${this.customer?.lastName}`.trim();
    this.recordLockService.acquire('customers', this.customerId, displayName, this.bankId, this.branchId)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => this.enterEditMode(),
        error: (err) => this.msg.add({
          severity: 'error',
          summary: this.translate.instant('COMMON.ERROR'),
          detail: err?.error?.message || this.translate.instant('CUSTOMER_DETAIL.TOASTS.LOAD_FAILED'),
        }),
      });
  }

  private enterEditMode() {
    this.isEditing = true;
    // Names typed here follow this branch's data entry setting.
    this.translit.useBranch(this.branchId);

    // Extract phone code
    let phone = this.customer.phoneNumber || '';
    let phoneCode = '+91';
    for (const code of ['+91', '+1', '+44', '+971', '+65', '+61']) {
      if (phone.startsWith(code)) { phoneCode = code; phone = phone.substring(code.length); break; }
    }

    // Find country by name
    const countryObj = this.countries.find(c => c.name === this.customer.country);
    const countryCode = countryObj?.code ?? 'IN';

    // emitEvent:false on every geography field here — this whole cascade is
    // resolved manually below (name → id per level, matching the customer's
    // already-stored address), so letting these patches also fire the
    // onCountryChange/onStateChange/onTownChange valueChanges subscriptions
    // (wired for live user interaction) would kick off a second, redundant
    // fetch chain per level and race to clear the very value being set here.
    this.editForm.patchValue({
      title:            this.customer.title     || '',
      firstName:        this.customer.firstName || '',
      middleName:       this.customer.middleName || '',
      lastName:         this.customer.lastName  || '',
      guardianName:     this.customer.guardianName || '',
      dateOfBirth:      this.customer.dateOfBirth ? new Date(this.customer.dateOfBirth).toISOString().split('T')[0] : '',
      gender:           this.customer.gender    || '',
      maritalStatus:    this.customer.maritalStatus || '',
      marriageDate:     this.customer.marriageDate ? new Date(this.customer.marriageDate).toISOString().split('T')[0] : '',
      customerCategory: this.customer.customerCategory || 'PUBLIC',
      phoneCode,
      phoneNumber:      phone,
      alternatePhoneNumber: this.customer.alternatePhoneNumber || '',
      email:            this.customer.email     || '',
      addressLine1:     this.customer.addressLine1 || '',
      addressLine2:     this.customer.addressLine2 || '',
      countryCode,
      pinCode:          this.customer.pinCode   || '',
      autoCreateSavingsAccount: this.customer.autoCreateSavingsAccount ?? true,
      autoCreateShareAccount:   this.customer.autoCreateShareAccount ?? true,
    }, { emitEvent: false });

    // Cascade load: country → states → towns → villages
    if (countryCode) {
      this.isLoadingStates = true;
      this.geoSvc.getStates(countryCode, true)
        .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingStates = false; this.cdr.detectChanges(); }))
        .subscribe({ next: (states) => {
          this.states = states;
          const stateObj = states.find(s => s.name === this.customer.state);
          if (stateObj) {
            this.editForm.get('stateId')?.enable();
            this.editForm.patchValue({ stateId: stateObj.id }, { emitEvent: false });
            this.isLoadingTowns = true;
            this.geoSvc.getTowns(stateObj.id, true)
              .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingTowns = false; this.cdr.detectChanges(); }))
              .subscribe({ next: (towns) => {
                this.towns = towns;
                const townObj = towns.find(t => t.name === this.customer.city);
                if (townObj) {
                  this.editForm.get('townId')?.enable();
                  this.editForm.patchValue({ townId: townObj.id }, { emitEvent: false });
                  this.isLoadingTaluks = true;
                  this.geoSvc.getTaluks(townObj.id, true)
                    .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingTaluks = false; this.cdr.detectChanges(); }))
                    .subscribe({ next: (taluks) => {
                      this.taluks = taluks;
                      const k = this.editForm.get('talukId');
                      if (taluks.length) { k?.enable(); k?.setValidators(Validators.required); }
                      const talukObj = taluks.find(t => t.name === this.customer.taluk) ?? (taluks.length === 1 ? taluks[0] : undefined);
                      if (!talukObj) { this.cdr.detectChanges(); return; }
                      k?.patchValue(talukObj.id, { emitEvent: false });
                      this.isLoadingVillages = true;
                      this.geoSvc.getTalukVillages(talukObj.id, true)
                        .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingVillages = false; this.cdr.detectChanges(); }))
                        .subscribe({ next: (villages) => {
                          this.villages = villages;
                          if (villages.length) this.editForm.get('villageId')?.enable();
                          const v = villages.find(v => v.name === this.customer.village);
                          if (v) this.editForm.patchValue({ villageId: v.id }, { emitEvent: false });
                          this.cdr.detectChanges();
                        }});
                    }});
                }
                this.cdr.detectChanges();
              }});
          }
          this.cdr.detectChanges();
        }});
    }
  }

  public cancelEdit() {
    this.isEditing = false;
    ['stateId','townId','talukId','villageId'].forEach(f => { this.editForm.get(f)?.disable(); this.editForm.get(f)?.setValue(''); });
    this.states = []; this.towns = []; this.taluks = []; this.villages = [];
    this.recordLockService.release('customers', this.customerId).pipe(takeUntil(this.destroy$)).subscribe({ error: () => {} });
  }

  // ── Geography cascade in edit ─────────────────────────────────────────────

  public onCountryChange(code: string) {
    const s = this.editForm.get('stateId'); const t = this.editForm.get('townId'); const v = this.editForm.get('villageId'); const k = this.editForm.get('talukId');
    this.states = []; this.towns = []; this.taluks = []; this.villages = [];
    s?.setValue(''); s?.disable(); t?.setValue(''); t?.disable(); k?.setValue(''); k?.disable(); v?.setValue(''); v?.disable();
    if (!code) return;
    this.isLoadingStates = true;
    this.geoSvc.getStates(code, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingStates = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (st) => { this.states = st; if (st.length) s?.enable(); if (st.length === 1) s?.setValue(st[0].id); this.cdr.detectChanges(); } });
  }

  public onStateChange(stateId: string) {
    const t = this.editForm.get('townId'); const v = this.editForm.get('villageId'); const k = this.editForm.get('talukId');
    this.towns = []; this.taluks = []; this.villages = [];
    t?.setValue(''); t?.disable(); k?.setValue(''); k?.disable(); v?.setValue(''); v?.disable();
    if (!stateId) return;
    this.isLoadingTowns = true;
    this.geoSvc.getTowns(stateId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingTowns = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (tw) => { this.towns = tw; if (tw.length) t?.enable(); if (tw.length === 1) t?.setValue(tw[0].id); this.cdr.detectChanges(); } });
  }

  public onTownChange(townId: string) {
    const k = this.editForm.get('talukId');
    const v = this.editForm.get('villageId');
    this.taluks = []; this.villages = [];
    k?.setValue(''); k?.disable(); k?.clearValidators(); k?.updateValueAndValidity({ emitEvent: false });
    v?.setValue(''); v?.disable();

    const town = this.towns.find(t => t.id === townId);
    if (town?.pinCode) {
      this.editForm.get('pinCode')?.setValue(town.pinCode);
    }

    if (!townId) return;
    this.isLoadingTaluks = true;
    this.geoSvc.getTaluks(townId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingTaluks = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (tl) => {
        this.taluks = tl;
        if (tl.length) { k?.setValidators(Validators.required); k?.enable(); }
        if (tl.length === 1) k?.setValue(tl[0].id);
        this.cdr.detectChanges();
      } });
  }

  public onTalukChange(talukId: string) {
    const v = this.editForm.get('villageId');
    this.villages = []; v?.setValue(''); v?.disable();
    const taluk = this.taluks.find(t => t.id === talukId);
    if (taluk?.pinCode) this.editForm.get('pinCode')?.setValue(taluk.pinCode);
    if (!talukId) return;
    this.isLoadingVillages = true;
    this.geoSvc.getTalukVillages(talukId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingVillages = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (vl) => { this.villages = vl; if (vl.length) v?.enable(); if (vl.length === 1) v?.setValue(vl[0].id); this.cdr.detectChanges(); } });
  }

  public onVillageChange(villageId: string) {
    const village = this.villages.find(v => v.id === villageId);
    if (village?.pinCode) {
      this.editForm.get('pinCode')?.setValue(village.pinCode);
    }
  }

  // ── Save ──────────────────────────────────────────────────────────────────

  // ── Typing a member's name on an English keyboard ─────────────────────────
  //
  // The same switch, previews and commit-on-save as the onboarding modal, so a
  // name that was captured in Kannada is also CORRECTED in Kannada. Without it
  // this page would be the one place a Kannada book quietly filled up with
  // English, since correcting a record is exactly when a clerk retypes a name.

  /** The preview panel re-reads the form, so a flip needs a render. */
  /**
   * A stored title code ('Mr.') shown in the reader's language.
   *
   * The code is what the record holds and what every integration expects; only
   * what appears on screen changes with the language.
   */
  public titleLabel(code: string | null | undefined): string {
    if (!code) return '';
    const opt = DROPDOWN_OPTIONS.TITLES.find((t) => t.value === code);
    return opt ? this.translate.instant(opt.label) + ' ' : code + ' ';
  }

  public saveDetails() {
    if (this.editForm.invalid) { this.editForm.markAllAsTouched(); this.cdr.detectChanges(); scrollToFirstInvalidField(document.body); return; }
    this.isSaving = true;
    const val = this.editForm.getRawValue();

    const selectedCountry = this.countries.find(c => c.code === val.countryCode);
    const selectedState   = this.states.find(s => s.id === val.stateId);
    const selectedTown    = this.towns.find(t => t.id === val.townId);
    const selectedTaluk   = this.taluks.find(t => t.id === val.talukId);
    const selectedVillage = this.villages.find(v => v.id === val.villageId);

    const payload = {
      // The script form is saved ALONGSIDE the Latin, never instead of it —
      // see CustomerEntity.localizedNames. Sent as null rather than omitted so
      // clearing a name in one script actually clears it.
      localizedNames:   collectLocalizedNames(this.translit, this.editForm),
      title:            val.title,
      firstName:        val.firstName.trim(),
      middleName:       val.middleName?.trim() || null,
      lastName:         val.lastName.trim(),
      guardianName:     val.guardianName?.trim() || null,
      dateOfBirth:      val.dateOfBirth,
      gender:           val.gender,
      maritalStatus:    val.maritalStatus || null,
      marriageDate:     val.marriageDate || null,
      customerCategory: val.customerCategory,
      phoneNumber:      `${val.phoneCode}${val.phoneNumber.trim()}`,
      alternatePhoneNumber: val.alternatePhoneNumber?.trim() || null,
      email:            val.email?.trim() || null,
      addressLine1:     val.addressLine1.trim(),
      addressLine2:     val.addressLine2?.trim() || null,
      // Falls back to the customer's already-stored name (never a bare '')
      // when the cascade found no matching geography record — a disabled,
      // unmatched control's required validator never runs, so without this
      // fallback a save would silently blank out valid stored location data.
      // See bank-general.component.ts's saveBankDetails() for the same fix.
      country:          selectedCountry?.name || this.customer?.country || val.countryCode,
      state:            selectedState?.name   || this.customer?.state   || '',
      city:             selectedTown?.name    || this.customer?.city    || '',
      taluk:            selectedTaluk?.name   || this.customer?.taluk   || null,
      village:          selectedVillage?.name || this.customer?.village || null,
      pinCode:          val.pinCode.trim(),
      // Only actually changeable while KYC is still PENDING (the edit-form
      // toggles are hidden otherwise) — harmless no-op to send unchanged
      // once KYC has already been acted on, since the one-time trigger has
      // already fired either way.
      autoCreateSavingsAccount: !!val.autoCreateSavingsAccount,
      autoCreateShareAccount:   !!val.autoCreateShareAccount,
    };

    this.http.patch(`/banks/${this.bankId}/branches/${this.branchId}/customers/${this.customerId}`, payload)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSaving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('CUSTOMER_DETAIL.TOASTS.SAVED_TITLE'), detail: this.translate.instant('CUSTOMER_DETAIL.TOASTS.SAVED') });
          this.isEditing = false;
          this.fetchCustomerDetails();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: m || this.translate.instant('CUSTOMER_DETAIL.TOASTS.UPDATE_FAILED') });
        },
      });
  }

  // ── KYC documents — saved immediately on change, independent of the main
  // edit form, so a KYC approver reviewing this page can add/remove proof
  // documents without needing to enter full edit mode. ──────────────────────
  public isSavingDocuments = false;

  public onDocumentsChange(documents: UploadedAttachment[]) {
    if (!this.customer) return;
    const previous = this.customer.documents;
    this.customer.documents = documents;
    this.isSavingDocuments = true;
    this.cdr.detectChanges();
    this.http.patch(`/banks/${this.bankId}/branches/${this.branchId}/customers/${this.customerId}`, { documents })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSavingDocuments = false; this.cdr.detectChanges(); }))
      .subscribe({
        error: (err) => {
          this.customer.documents = previous;
          this.cdr.detectChanges();
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('CUSTOMER_DETAIL.TOASTS.UPDATE_FAILED') });
        },
      });
  }

  // ── Status toggle ─────────────────────────────────────────────────────────

  public showStatusConfirm = false;

  public toggleCustomerStatus() {
    if (!this.customer || this.isUpdatingStatus) return;
    this.showStatusConfirm = true;
  }

  public confirmToggleCustomerStatus() {
    if (!this.customer) return;
    this.isUpdatingStatus = true;
    const newStatus = !this.customer.isActive;
    this.http.patch(`/banks/${this.bankId}/branches/${this.branchId}/customers/${this.customerId}/status`, { isActive: newStatus })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isUpdatingStatus = false; this.showStatusConfirm = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.customer.isActive = newStatus;
          this.msg.add({ severity: 'success', summary: this.translate.instant('CUSTOMER_DETAIL.TOASTS.STATUS_UPDATED_TITLE'), detail: this.translate.instant(newStatus ? 'CUSTOMER_DETAIL.TOASTS.ACTIVATED' : 'CUSTOMER_DETAIL.TOASTS.SUSPENDED') });
          this.cdr.detectChanges();
        },
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('CUSTOMER_DETAIL.TOASTS.OPERATION_FAILED') }),
      });
  }

  // ── Resubmit KYC ──────────────────────────────────────────────────────────

  /**
   * A rejection used to be a dead end: the profile stayed editable, so staff
   * could fix whatever the approver objected to, but there was no way to put
   * the corrected record back in front of them — the only workaround was a
   * duplicate CIF. This is the route back to PENDING.
   */
  public showResubmitModal = false;
  public isResubmitting = false;
  public resubmitNote = '';
  /** Held so the modal can still show WHAT was rejected after the server has
   *  cleared the reason off the record (it no longer applies once the record
   *  is pending again). */
  public resubmitPriorReason = '';

  public openResubmitModal() {
    if (this.isResubmitting) return;
    this.resubmitNote = '';
    this.resubmitPriorReason = this.customer?.kycRejectionReason || '';
    this.showResubmitModal = true;
  }

  public confirmResubmitKyc() {
    if (!this.customer || this.isResubmitting) return;
    this.isResubmitting = true;
    const note = this.resubmitNote.trim();
    this.http.patch<any>(`/banks/${this.bankId}/branches/${this.branchId}/customers/${this.customerId}/resubmit-kyc`,
                         note ? { note } : {})
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isResubmitting = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          this.showResubmitModal = false;
          this.msg.add({
            severity: 'success',
            summary: this.translate.instant('CUSTOMER_DETAIL.RESUBMIT_KYC.TOAST_TITLE'),
            // The server decides between "back in the queue" and "auto-verified,
            // nobody configured to review it" — surface whichever actually
            // happened rather than always promising a review.
            detail: res?.message || this.translate.instant('CUSTOMER_DETAIL.RESUBMIT_KYC.TOAST_DETAIL'),
          });
          this.fetchCustomerDetails();
        },
        error: (err) => this.msg.add({
          severity: 'error',
          summary: this.translate.instant('COMMON.ERROR'),
          detail: err?.error?.message || this.translate.instant('CUSTOMER_DETAIL.TOASTS.OPERATION_FAILED'),
        }),
      });
  }

  // ── Delete ────────────────────────────────────────────────────────────────

  public confirmDelete() { this.showDeleteModal = true; }

  public executeDelete() {
    this.isDeleting = true;
    this.http.delete(`/banks/${this.bankId}/branches/${this.branchId}/customers/${this.customerId}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isDeleting = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('CUSTOMER_DETAIL.TOASTS.DELETED_TITLE'), detail: this.translate.instant('CUSTOMER_DETAIL.TOASTS.DELETED') });
          this.showDeleteModal = false;
          const target = this.viewerIsBranchScoped ? ['/branch/customers'] : ['/banks', this.bankId, 'branches', this.branchId];
          setTimeout(() => this.router.navigate(target), 1000);
        },
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('CUSTOMER_DETAIL.TOASTS.OPERATION_FAILED') }),
      });
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  public setTab(tab: string) {
    this.activeTab = tab;
    // Persists into the URL so Location.back() (app-back-button) from a
    // linked detail page (an account, a loan) restores this exact tab
    // instead of resetting to the default.
    writeListFilters(this.router, this.route, { tab });
    this.cdr.detectChanges();
  }

  public isInvalid(field: string): boolean {
    const ctrl = this.editForm.get(field);
    return !!(ctrl?.invalid && (ctrl.dirty || ctrl.touched));
  }

  /**
   * The validation message for a field, entirely in the user's language.
   *
   * The label is looked up rather than passed in: templates used to hand this
   * an English string, which produced "Title ಅಗತ್ಯವಿದೆ." on a Kannada form.
   */
  public errorMsg(field: string, label?: string): string {
    const ctrl = this.editForm.get(field);
    if (!ctrl?.errors) return '';
    if (ctrl.errors['pattern'] && !ctrl.errors['required']) {
      if (field === 'phoneNumber' || field === 'alternatePhoneNumber') {
        return this.translate.instant('VALIDATION.PHONE_10_DIGIT');
      }
      if (field === 'email') return this.translate.instant('VALIDATION.INVALID_EMAIL');
      if (field.includes('Name')) return this.translate.instant('VALIDATION.NAME_LETTERS_ONLY');
    }
    const key = CUSTOMER_FIELD_LABEL_KEYS[field];
    const resolved = key ? this.translate.instant(key) : (label ?? field);
    return getFieldErrorMessage(ctrl, resolved, this.translate);
  }

  public getKycBadge(status: string): string {
    const map: Record<string, string> = {
      VERIFIED: 'badge-green', PENDING: 'badge-amber',
      REJECTED: 'badge-red',   EXPIRED: 'badge-red',
    };
    return map[status] ?? 'badge-gray';
  }

  public getCategoryBadge(cat: string): string {
    const map: Record<string, string> = {
      PUBLIC: 'badge-blue', STAFF: 'badge-purple',
      SENIOR_CITIZEN: 'badge-green', CORPORATE: 'badge-amber',
    };
    return map[cat] ?? 'badge-gray';
  }

  public categoryLabel(cat: string | null | undefined): string {
    return this.categories.find((c) => c.value === (cat || 'PUBLIC'))?.label ?? (cat || 'PUBLIC');
  }

  public genderLabel(g: string | null | undefined): string {
    return this.genders.find((o) => o.value === g)?.label ?? (g || '—');
  }

  public maritalStatusLabel(m: string | null | undefined): string {
    return this.maritalStatuses.find((o) => o.value === m)?.label ?? (m || '—');
  }

  public docTypeLabel(code: string | null | undefined): string {
    if (!code) return '';
    return this.documentTypes.find((d) => d.id === code)?.name ?? code;
  }

  // Renders a stored metadata value against its own field definition — SELECT
  // options resolve to their label, BOOLEAN to Yes/No, everything else as-is.
  public customFieldValue(def: CustomFieldDefinition): string {
    const raw = this.customer?.metadata?.[def.fieldKey];
    if (raw === undefined || raw === null || raw === '') return '—';
    if (def.dataType === 'BOOLEAN') return raw ? 'Yes' : 'No';
    if (def.dataType === 'SELECT') return def.options?.find((o) => o.value === raw)?.label ?? raw;
    if (def.dataType === 'DATE') return new Date(raw).toLocaleDateString();
    return String(raw);
  }
}
