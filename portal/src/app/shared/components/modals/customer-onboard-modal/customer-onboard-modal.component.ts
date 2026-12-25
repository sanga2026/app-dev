import { CustomFieldsInputsComponent } from '../../custom-fields/custom-fields-inputs/custom-fields-inputs.component';
import { activeDefs, buildCustomFieldsGroup, customFieldDisplay, customFieldsPayload } from '../../custom-fields/custom-fields.util';
import { OfflineService } from '../../../../core/offline/offline.service';
import {
  Component, OnInit, OnDestroy, OnChanges, SimpleChanges,
  Input, Output, EventEmitter, inject, ChangeDetectorRef, ViewChild, ElementRef
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize, switchMap, of } from 'rxjs';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { AppValidators } from '../../../../core/utils/app-validators.util';
import { DROPDOWN_OPTIONS } from '../../../../shared/constants/dropdown-options.constant';
import { GeographyService } from '../../../../shared/services/geography.service';
import { MasterDataService } from '../../../../shared/services/master-data.service';
import { CustomFieldsService } from '../../../../shared/services/custom-fields.service';
import { Country, State, Town, Taluk, Village } from '../../../../shared/models/geography.model';
import { CustomFieldDefinition } from '../../../../shared/models/custom-field.model';
import { scrollToFirstInvalidField, scrollContainerToTop } from '../../../../core/utils/form-scroll.util';
import { notFutureDateValidator, todayIsoDate } from '../../../../core/utils/date-validators.util';
import { ReferenceListService, DropdownOption } from '../../../../core/services/reference-list.service';

import { DialogModule }      from 'primeng/dialog';
import { InputSwitchModule } from 'primeng/inputswitch';
import { TooltipModule } from 'primeng/tooltip';
import { HasPermissionDirective } from '../../../directives/has-permission.directive';
import { DigitsOnlyDirective } from '../../../directives/digits-only.directive';
import { AttachmentPickerComponent } from '../../attachment-picker/attachment-picker.component';
import { UploadedAttachment } from '../../../models/attachment.model';
import { CUSTOMER_FIELD_LABEL_KEYS } from '../../../utils/customer-field-labels.util';
import { getFieldErrorMessage } from '../../../utils/validation.util';
import { SearchSelectComponent, SearchSelectOption } from '../../../components/ui/search-select/search-select.component';
import { ButtonComponent } from '../../../components/ui/button/button.component';
import { TranslitPreviewComponent } from '../../ui/translit-preview/translit-preview.component';
import { TransliterationService } from '../../../../core/services/transliteration.service';
import { canTransliterateTo, transliterate } from '../../../utils/transliterate.util';
import {
  collectLocalizedNames,
} from '../../../utils/transliterable-form.util';

@Component({
  selector: 'app-customer-onboard-modal',
  standalone: true,
  imports: [
    CustomFieldsInputsComponent,
    CommonModule, ReactiveFormsModule, TranslateModule,
    DialogModule, InputSwitchModule, TooltipModule, HasPermissionDirective, AttachmentPickerComponent,
    DigitsOnlyDirective, SearchSelectComponent, ButtonComponent,
    TranslitPreviewComponent,
  ],
  templateUrl: './customer-onboard-modal.component.html',
})
export class CustomerOnboardModalComponent implements OnInit, OnDestroy, OnChanges {
  @Input() visible = false;
  @Input() bankId!: string;
  @Input() branchId!: string;

  @Output() visibleChange    = new EventEmitter<boolean>();
  @Output() onCustomerCreated = new EventEmitter<any>();

  @ViewChild('modalBody') private modalBody?: ElementRef<HTMLElement>;

  // Shown as a fixed banner right below the header (outside the scrollable
  // body) so it's visible regardless of which step/scroll position the user
  // is on — a toast alone can be missed or dismissed before it's read.
  public apiError: string | null = null;

  private http = inject(HttpClient);
  private fb   = inject(FormBuilder);
  private msg  = inject(MessageService);
  private translate = inject(TranslateService);
  private cdr  = inject(ChangeDetectorRef);
  readonly translit = inject(TransliterationService);
  private geoSvc  = inject(GeographyService);
  private masterSvc = inject(MasterDataService);
  private customFieldsSvc = inject(CustomFieldsService);
  private referenceListSvc = inject(ReferenceListService);
  /** Offline mode: the new member is saved on this PC and created when the line returns. */
  readonly offline = inject(OfflineService);
  private destroy$ = new Subject<void>();

  // ── Wizard ──────────────────────────────────────────────────────────────
  currentStep = 0;
  readonly baseSteps = [
    { label: 'CUSTOMER_ONBOARD_MODAL.SECTIONS.PERSONAL', icon: 'pi-user'       },
    { label: 'CUSTOMER_ONBOARD_MODAL.SECTIONS.CONTACT',  icon: 'pi-map-marker' },
    { label: 'CUSTOMER_ONBOARD_MODAL.SECTIONS.KYC',      icon: 'pi-id-card'    },
  ];
  readonly reviewStep = { label: 'CUSTOMER_ONBOARD_MODAL.SECTIONS.REVIEW', icon: 'pi-eye' };
  get steps() {
    const s = this.hasCustomFields
      ? [...this.baseSteps, { label: 'CUSTOMER_ONBOARD_MODAL.SECTIONS.ADDITIONAL', icon: 'pi-sliders-h' }]
      : [...this.baseSteps];
    return [...s, this.reviewStep];
  }
  get isLastStep(): boolean { return this.currentStep === this.steps.length - 1; }

  // ── Bank-defined custom fields (extensibility) ───────────────────────────
  public customFieldDefs: CustomFieldDefinition[] = [];
  public get hasCustomFields(): boolean { return this.customFieldDefs.length > 0; }

  public customerForm!: FormGroup;
  public isSubmitting = false;
  public stepDirection: 'forward' | 'backward' = 'forward';

  // KYC proof documents — optional, not tied to the reactive form since
  // they're uploaded independently (see AttachmentPickerComponent).
  public documents: UploadedAttachment[] = [];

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
  public countryCodes   = DROPDOWN_OPTIONS.COUNTRY_CODES;
  // Bound to the Date of Birth input's [max] so the native picker itself
  // can't even offer a future date — belt-and-suspenders alongside
  // notFutureDateValidator() on the control.
  public readonly maxDob = todayIsoDate();

  // ── Platform-managed (Reference Data) ────────────────────────────────────
  public genders: DropdownOption[] = [];
  public maritalStatuses: DropdownOption[] = [];
  public categories: DropdownOption[] = [];
  public occupations: DropdownOption[] = [];

  // ── Dynamic from API ─────────────────────────────────────────────────────
  public documentTypes: any[] = [];
  public isLoadingDocs = false;
  /**
   * Reference text stored only in English, shown in the reader's script.
   *
   * Document types and geography live in tables with one English `name`
   * column, so a Kannada branch was reading a Kannada form with "Aadhaar Card"
   * and "Bangalore" scattered through it. Until those tables carry curated
   * labels per language, sounding the name out is far better than leaving it
   * unreadable — and for the names that matter it is not a guess, because
   * their real Kannada names are in the engine's dictionary.
   *
   * The stored VALUE is untouched; only the label changes.
   */
  private inReadersScript(text: string): string {
    const lang = this.translate.currentLang || this.translate.getDefaultLang();
    return canTransliterateTo(lang) ? transliterate(text, lang) : text;
  }

  public get documentTypeOptions(): SearchSelectOption[] {
    return this.documentTypes.map((d) => {
      const name = this.inReadersScript(d.name);
      return { value: d.id, label: d.isMandatory ? `${name} ✦` : name };
    });
  }

  // Geography — full cascade
  public countries:  Country[] = [];
  public states:     State[]   = [];
  public towns:      Town[]    = [];
  public taluks:     Taluk[]   = [];
  public villages:   Village[] = [];
  public isLoadingCountries = false;
  public isLoadingStates    = false;
  public isLoadingTowns     = false;
  public isLoadingVillages  = false;
  public isLoadingTaluks    = false;
  public get countryOptions(): SearchSelectOption[] {
    return this.countries.map((c) => ({ value: c.code, label: `${c.flag} ${this.inReadersScript(c.name)}` }));
  }
  public get stateOptions(): SearchSelectOption[] {
    return this.states.map((s) => ({ value: s.id, label: this.inReadersScript(s.name) }));
  }
  public get townOptions(): SearchSelectOption[] {
    return this.towns.map((t) => ({ value: t.id, label: this.inReadersScript(t.name) }));
  }
  public get talukOptions(): SearchSelectOption[] {
    return this.taluks.map((t) => ({ value: t.id, label: this.inReadersScript(t.name) }));
  }
  public get villageOptions(): SearchSelectOption[] {
    return this.villages.map((v) => ({ value: v.id, label: this.inReadersScript(v.name) }));
  }
  public get fatcaCrsStatusOptions(): SearchSelectOption[] {
    return ['PENDING', 'NOT_REPORTABLE', 'REPORTABLE_US', 'REPORTABLE_OTHER'].map((v) => ({
      value: v, label: this.translate.instant(`CUSTOMER_ONBOARD_MODAL.KYC.FATCA_OPTIONS.${v}`),
    }));
  }

  ngOnInit() {
    this.initForm();
    this.loadCountries();
    this.loadDocumentTypes();
    this.loadCustomFields();
    this.referenceListSvc.options('GENDER').pipe(takeUntil(this.destroy$)).subscribe((opts) => { this.genders = opts; this.cdr.detectChanges(); });
    this.referenceListSvc.options('MARITAL_STATUS').pipe(takeUntil(this.destroy$)).subscribe((opts) => { this.maritalStatuses = opts; this.cdr.detectChanges(); });
    this.referenceListSvc.options('CUSTOMER_CATEGORY').pipe(takeUntil(this.destroy$)).subscribe((opts) => { this.categories = opts; this.cdr.detectChanges(); });
    this.referenceListSvc.options('OCCUPATION').pipe(takeUntil(this.destroy$)).subscribe((opts) => { this.occupations = opts; this.cdr.detectChanges(); });

    // app-search-select has no native (change) event to bind in the template
    // (it's a ControlValueAccessor, not a native <select>) — react to the
    // control's own valueChanges instead, which fires on both a user pick
    // and a programmatic reset, same as the old (change) handler did.
    this.customerForm.get('governmentIdType')?.valueChanges
      .pipe(takeUntil(this.destroy$))
      .subscribe((docTypeId) => this.onDocumentTypeChange(docTypeId));

    // Same reasoning for the Country → State → Town → Village cascade —
    // each level's own onXChange() already resets/disables/reloads the
    // level(s) below it, so a valueChanges subscription per level is a
    // drop-in replacement for the old (change) bindings.
    this.customerForm.get('countryCode')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((code) => this.onCountryChange(code));
    this.customerForm.get('stateId')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((stateId) => this.onStateChange(stateId));
    this.customerForm.get('townId')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((townId) => this.onTownChange(townId));
    this.customerForm.get('talukId')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((talukId) => this.onTalukChange(talukId));
    this.customerForm.get('villageId')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((villageId) => this.onVillageChange(villageId));
  }

  private loadCustomFields() {
    this.customFieldsSvc.getAll('CUSTOMER')
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (defs) => {
          this.customFieldDefs = activeDefs(defs);
          this.buildCustomFieldsGroup();
          this.cdr.detectChanges();
        },
        error: () => { this.customFieldDefs = []; },
      });
  }

  /** Builds a nested 'customFields' FormGroup whose controls/validators mirror the bank's own definitions. */
  private buildCustomFieldsGroup() {
    if (!this.customerForm) return;
    if (this.customerForm.contains('customFields')) {
      this.customerForm.removeControl('customFields');
    }
    this.customerForm.addControl('customFields', buildCustomFieldsGroup(this.fb, this.customFieldDefs));
  }

  get customFieldsGroup(): FormGroup {
    return this.customerForm.get('customFields') as FormGroup;
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['visible']?.currentValue === true) {
      this.currentStep = 0;
      // Names typed here follow this branch's data entry setting.
      this.translit.useBranch(this.branchId);
      if (this.customerForm) this.resetForm();
    }
  }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  // ── Init ─────────────────────────────────────────────────────────────────

  private initForm() {
    this.customerForm = this.fb.group({
      // Step 1 — Personal
      title:            ['', Validators.required],
      firstName:        ['', [Validators.required, Validators.pattern(AppValidators.FIRST_NAME_REGEX), Validators.maxLength(100)]],
      middleName:       ['', [Validators.pattern(AppValidators.MIDDLE_NAME_REGEX), Validators.maxLength(100)]],
      lastName:         ['', [Validators.required, Validators.pattern(AppValidators.LAST_NAME_REGEX), Validators.maxLength(100)]],
      guardianName:     ['', Validators.maxLength(150)],
      dateOfBirth:      ['', [Validators.required, notFutureDateValidator()]],
      gender:           ['', Validators.required],
      maritalStatus:    ['', Validators.required],
      marriageDate:     [''],
      occupation:       [''],
      customerCategory: ['PUBLIC', Validators.required],
      isNRI:            [false],

      // Step 2 — Contact & Address
      phoneCode:            ['+91', Validators.required],
      phoneNumber:          ['', [Validators.required, Validators.pattern(AppValidators.MOBILE_REGEX)]],
      alternatePhoneNumber: ['', [Validators.pattern(AppValidators.ALTERNATE_PHONE_REGEX)]],
      email:                ['', [Validators.pattern(AppValidators.EMAIL_REGEX), Validators.maxLength(150)]],
      addressLine1:         ['', [Validators.required, Validators.maxLength(255)]],
      addressLine2:         ['', Validators.maxLength(255)],
      countryCode:          ['', Validators.required],
      stateId:              [{ value: '', disabled: true }, Validators.required],
      townId:               [{ value: '', disabled: true }, Validators.required],
      // Optional — a customer's postal address may resolve down only to the
      // town/city level (no distinct village/locality on file), and forcing
      // a selection here blocked exactly that common case.
      // Required only when the district has taluks on file (see onTownChange).
      talukId:              [{ value: '', disabled: true }],
      villageId:            [{ value: '', disabled: true }],
      pinCode:              ['', [Validators.required, Validators.pattern(AppValidators.POSTAL_CODE_REGEX)]],

      // Step 3 — KYC
      governmentIdType: ['', Validators.required],
      governmentId:     ['', [Validators.required, Validators.maxLength(50)]],
      cKycNumber:       ['', Validators.maxLength(50)],
      eKycNumber:       ['', Validators.maxLength(50)],
      gstin:            ['', Validators.maxLength(15)],
      panNumber:        ['', [Validators.pattern(AppValidators.PAN_REGEX)]],
      fatcaCrsStatus:   ['PENDING'],
      // Both checked by default — see CustomerEntity.autoCreateSavingsAccount/
      // autoCreateShareAccount's own doc comment. Read only once, when KYC
      // actually becomes VERIFIED (immediately here if no approver is
      // configured, or later when one acts from My Tasks).
      autoCreateSavingsAccount: [true],
      autoCreateShareAccount:   [true],
    });
  }

  private resetForm() {
    this.phoneNote = null;
    this.phoneNoteFor = null;
    this.customerForm.reset({
      customerCategory: 'PUBLIC', phoneCode: '+91', isNRI: false,
      autoCreateSavingsAccount: true, autoCreateShareAccount: true,
    });
    this.documents = [];
    ['stateId','townId','talukId','villageId'].forEach(f => {
      this.customerForm.get(f)?.disable();
      this.customerForm.get(f)?.setValue('');
    });
    this.states = []; this.towns = []; this.taluks = []; this.villages = [];
    this.currentStep = 0;
    this.pickOnlyCountry();
    this.apiError = null;
  }

  // ── Wizard navigation ─────────────────────────────────────────────────────

  get stepFields(): string[][] {
    const fields = [
      ['title','firstName','lastName','dateOfBirth','gender','maritalStatus','customerCategory'],
      ['phoneNumber','addressLine1','countryCode','stateId','townId','talukId','pinCode'],
      ['governmentIdType','governmentId'],
    ];
    if (this.hasCustomFields) {
      fields.push(this.customFieldDefs.map(d => `customFields.${d.fieldKey}`));
    }
    return fields;
  }

  /** Grouped label/value summary for the final Review step — mirrors the
   * Bank onboarding modal's reviewRows pattern, split into sections since
   * a customer has far more fields than a bank does. Enum labels are
   * resolved to their translated display text here (not left as raw codes
   * or translation keys) since the review step renders plain text, not
   * `| translate`-piped bindings, for every row. */
  get reviewSections(): { title: string; rows: { label: string; value: string }[] }[] {
    const val = this.customerForm?.getRawValue() ?? {};
    const label = (list: { label: string; value: string }[], v: string) =>
      list.find(o => o.value === v)?.label ?? v;
    const translated = (list: { label: string; value: string }[], v: string) => {
      const l = label(list, v);
      return l ? this.translate.instant(l) : '';
    };

    const selectedCountry = this.countries.find(c => c.code === val.countryCode);
    const selectedState   = this.states.find(s => s.id === val.stateId);
    const selectedTown    = this.towns.find(t => t.id === val.townId);
    const selectedTaluk   = this.taluks.find(t => t.id === val.talukId);
    const selectedVillage = this.villages.find(v => v.id === val.villageId);
    const selectedDoc     = this.documentTypes.find(d => d.id === val.governmentIdType);

    // The review is the last thing a clerk reads before committing, so it has
    // to show what will actually be SAVED — which, for a name typed in
    // English with the aid on, is the script form. Showing the Latin here and
    // the Kannada afterwards on the profile would look like the save changed
    // the data.
    const script = this.translit.script;
    const asSaved = (field: string, raw: string): string => {
      if (!script || !raw) return raw;
      return this.translit.preview(raw) ?? raw;
    };

    const t = (key: string, params?: Record<string, unknown>) => this.translate.instant(key, params);
    const yn = (v: boolean) => (v ? this.translate.instant('COMMON.YES') : this.translate.instant('COMMON.NO'));

    const sections = [
      {
        title: t('CUSTOMER_ONBOARD_MODAL.SECTIONS.PERSONAL'),
        rows: [
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.NAME'), value: [
              label(this.titles, val.title),
              asSaved('firstName', val.firstName),
              asSaved('middleName', val.middleName),
              asSaved('lastName', val.lastName),
            ].filter(Boolean).join(' ') },
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.GUARDIAN'), value: asSaved('guardianName', val.guardianName) || '—' },
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.DOB'), value: val.dateOfBirth || '—' },
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.GENDER'), value: translated(this.genders, val.gender) },
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.MARITAL_STATUS'), value: translated(this.maritalStatuses, val.maritalStatus) },
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.MARRIAGE_DATE'), value: val.marriageDate || '—' },
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.OCCUPATION'), value: val.occupation ? translated(this.occupations, val.occupation) : '—' },
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.CATEGORY'), value: translated(this.categories, val.customerCategory) },
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.NRI'), value: yn(val.isNRI) },
        ],
      },
      {
        title: t('CUSTOMER_ONBOARD_MODAL.SECTIONS.CONTACT'),
        rows: [
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.PHONE'), value: val.phoneNumber ? `${val.phoneCode} ${val.phoneNumber}` : '—' },
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.ALT_PHONE'), value: val.alternatePhoneNumber || '—' },
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.EMAIL'), value: val.email || '—' },
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.ADDRESS_1'), value: asSaved('addressLine1', val.addressLine1) || '—' },
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.ADDRESS_2'), value: asSaved('addressLine2', val.addressLine2) || '—' },
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.LOCATION'), value: [selectedVillage?.name, selectedTaluk?.name, selectedTown?.name, selectedState?.name, selectedCountry?.name]
              .filter(Boolean).map((n) => this.inReadersScript(String(n))).join(', ') },
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.PIN_CODE'), value: val.pinCode || '—' },
        ],
      },
      {
        title: t('CUSTOMER_ONBOARD_MODAL.SECTIONS.KYC'),
        rows: [
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.ID_TYPE'), value: selectedDoc ? this.inReadersScript(selectedDoc.name) : '—' },
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.ID_NUMBER'), value: val.governmentId || '—' },
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.CKYC'), value: val.cKycNumber || '—' },
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.EKYC'), value: val.eKycNumber || '—' },
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.GSTIN'), value: val.gstin || '—' },
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.PAN'), value: val.panNumber || '—' },
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.KYC_DOCS'), value: this.documents.length ? t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.KYC_DOCS_ATTACHED', { count: this.documents.length }) : t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.KYC_DOCS_NONE') },
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.AUTO_SAVINGS'), value: yn(val.autoCreateSavingsAccount) },
          { label: t('CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.AUTO_SHARE'), value: yn(val.autoCreateShareAccount) },
        ],
      },
    ];

    if (this.hasCustomFields) {
      sections.push({
        title: t('CUSTOMER_ONBOARD_MODAL.SECTIONS.ADDITIONAL'),
        rows: this.customFieldDefs.map(def => {
          const raw = val.customFields?.[def.fieldKey];
          return { label: def.label, value: customFieldDisplay(def, raw, t('COMMON.YES'), t('COMMON.NO')) };
        }),
      });
    }

    return sections;
  }

  /**
   * The name in the society's script, to be saved alongside what was typed.
   *
   * Nothing is overwritten: the Latin the clerk typed stays in the form and in
   * the Latin columns, because that is what customer search matches and what a
   * cheque, an NEFT line and a regulatory return carry.
   */
  private localizedNames(): Record<string, Record<string, string>> | null {
    return collectLocalizedNames(this.translit, this.customerForm);
  }

  
  /** True while the server checks this step's answers. */
  public checkingStep = false;
  /** Note under the phone box when other customers use the same number. */
  public phoneNote: string | null = null;
  /** The phone the note was shown for: pressing Next again goes on. */
  private phoneNoteFor: string | null = null;

  nextStep() {
    const fields = this.stepFields[this.currentStep];
    let invalid = false;
    fields.forEach(f => {
      const ctrl = this.customerForm.get(f);
      ctrl?.markAsTouched();
      if (ctrl?.invalid) invalid = true;
    });
    if (invalid) {
      this.cdr.detectChanges();
      scrollToFirstInvalidField(this.modalBody?.nativeElement || document.body);
      return;
    }
    const check = this.stepCheck(this.currentStep);
    if (check) { this.runStepCheck(check); return; }
    this.advanceStep();
  }

  /** What the server checks on this step: phone on Contact, ID number and PAN on Identity. */
  private stepCheck(step: number): Record<string, string> | null {
    const v = this.customerForm.getRawValue();
    if (step === 1) {
      const phone = `${v.phoneCode ?? ''}${(v.phoneNumber ?? '').trim()}`;
      if (!v.phoneNumber?.trim() || this.phoneNoteFor === phone) return null;
      return { phoneNumber: phone };
    }
    if (step === 2) {
      const body: Record<string, string> = {};
      const gid = v.governmentId?.toUpperCase().replace(/\s+/g, '');
      if (gid) body['governmentId'] = gid;
      const pan = v.panNumber?.toUpperCase().trim();
      if (pan) body['panNumber'] = pan;
      return Object.keys(body).length ? body : null;
    }
    return null;
  }

  private runStepCheck(body: Record<string, string>) {
    if (this.checkingStep) return;
    this.checkingStep = true;
    this.cdr.detectChanges();
    this.http.post<any>(`/banks/${this.bankId}/branches/${this.branchId}/customers/onboard-check`, body)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.checkingStep = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          const conflicts: { field: string; message: string }[] = res?.data?.conflicts ?? [];
          const notes: { field: string; message: string }[] = res?.data?.notes ?? [];
          if (conflicts.length) {
            conflicts.forEach((c) => this.markTaken(c.field, c.message));
            this.cdr.detectChanges();
            scrollToFirstInvalidField(this.modalBody?.nativeElement || document.body);
            return;
          }
          const phone = notes.find((n) => n.field === 'phoneNumber');
          if (phone && body['phoneNumber']) {
            // Shown once and the clerk stays on the step to read it;
            // pressing Next again with the same number goes on.
            this.phoneNote = phone.message;
            this.phoneNoteFor = body['phoneNumber'];
            this.cdr.detectChanges();
            return;
          }
          if (body['phoneNumber']) { this.phoneNote = null; this.phoneNoteFor = body['phoneNumber']; }
          this.advanceStep();
        },
        // The check is a help, not a gate: Create runs the same check again.
        error: () => this.advanceStep(),
      });
  }

  /** Marks a box as already used; typing in it clears the mark (validators re-run). */
  private markTaken(field: string, message: string) {
    const ctrl = this.customerForm.get(field);
    if (!ctrl) return;
    ctrl.setErrors({ ...(ctrl.errors ?? {}), taken: message });
    ctrl.markAsTouched();
  }

  /** The box's "already used" message, if any. */
  public takenMsg(field: string): string | null {
    return (this.customerForm.get(field)?.errors?.['taken'] as string) ?? null;
  }

  /** Phone changed: the old note no longer applies. */
  public onPhoneEdited() {
    this.phoneNote = null;
    this.phoneNoteFor = null;
  }

  private advanceStep() {
    if (this.currentStep < this.steps.length - 1) {
      this.stepDirection = 'forward';
      this.currentStep++;
      this.apiError = null;
      this.cdr.detectChanges();
      scrollContainerToTop(this.modalBody?.nativeElement);
    }
  }

  prevStep() {
    if (this.currentStep > 0) {
      this.stepDirection = 'backward';
      this.currentStep--;
      this.cdr.detectChanges();
      scrollContainerToTop(this.modalBody?.nativeElement);
    }
  }

  // ── Data loaders ──────────────────────────────────────────────────────────

  private loadCountries() {
    this.isLoadingCountries = true;
    this.geoSvc.getCountries(true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingCountries = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (c) => { this.countries = c; this.pickOnlyCountry(); this.cdr.detectChanges(); } });
  }

  /** When only one value is kept at a level, choose it so the clerk starts at the next one. */
  private pickOnlyCountry() {
    const c = this.customerForm?.get('countryCode');
    if (this.countries.length === 1 && c && !c.value) c.setValue(this.countries[0].code);
  }

  private loadDocumentTypes() {
    this.isLoadingDocs = true;
    this.masterSvc.getDocumentTypes(true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingDocs = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (docs: any[]) => { this.documentTypes = docs; this.cdr.detectChanges(); } });
  }

  // ── Geography cascade ─────────────────────────────────────────────────────

  public onCountryChange(code: string) {
    const s = this.customerForm.get('stateId');
    const t = this.customerForm.get('townId');
    const v = this.customerForm.get('villageId');
    const k = this.customerForm.get('talukId');
    this.states = []; this.towns = []; this.taluks = []; this.villages = [];
    s?.setValue(''); s?.disable();
    t?.setValue(''); t?.disable();
    k?.setValue(''); k?.disable();
    v?.setValue(''); v?.disable();
    if (!code) return;
    this.isLoadingStates = true;
    this.geoSvc.getStates(code, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingStates = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (st) => { this.states = st; if (st.length) s?.enable(); if (st.length === 1) s?.setValue(st[0].id); this.cdr.detectChanges(); }, error: () => this.cdr.detectChanges() });
  }

  public onStateChange(stateId: string) {
    const t = this.customerForm.get('townId');
    const v = this.customerForm.get('villageId');
    const k = this.customerForm.get('talukId');
    this.towns = []; this.taluks = []; this.villages = [];
    t?.setValue(''); t?.disable();
    k?.setValue(''); k?.disable();
    v?.setValue(''); v?.disable();
    if (!stateId) return;
    this.isLoadingTowns = true;
    this.geoSvc.getTowns(stateId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingTowns = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (tw) => { this.towns = tw; if (tw.length) t?.enable(); if (tw.length === 1) t?.setValue(tw[0].id); this.cdr.detectChanges(); }, error: () => this.cdr.detectChanges() });
  }

  /** District chosen → load its taluks (required when the district has any). */
  public onTownChange(townId: string) {
    const k = this.customerForm.get('talukId');
    const v = this.customerForm.get('villageId');
    this.taluks = []; this.villages = [];
    k?.setValue(''); k?.disable(); k?.clearValidators(); k?.updateValueAndValidity({ emitEvent: false });
    v?.setValue(''); v?.disable();

    const town = this.towns.find(t => t.id === townId);
    if (town?.pinCode) {
      this.customerForm.get('pinCode')?.setValue(town.pinCode);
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
      }, error: () => this.cdr.detectChanges() });
  }

  /** Taluk chosen → load its villages. */
  public onTalukChange(talukId: string) {
    const v = this.customerForm.get('villageId');
    this.villages = [];
    v?.setValue(''); v?.disable();
    const taluk = this.taluks.find(t => t.id === talukId);
    if (taluk?.pinCode) this.customerForm.get('pinCode')?.setValue(taluk.pinCode);
    if (!talukId) return;
    this.isLoadingVillages = true;
    this.geoSvc.getTalukVillages(talukId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingVillages = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (vl) => { this.villages = vl; if (vl.length) v?.enable(); if (vl.length === 1) v?.setValue(vl[0].id); this.cdr.detectChanges(); }, error: () => this.cdr.detectChanges() });
  }

  public onVillageChange(villageId: string) {
    const village = this.villages.find(v => v.id === villageId);
    if (village?.pinCode) {
      this.customerForm.get('pinCode')?.setValue(village.pinCode);
    }
  }

  // ── Document type → apply regex validation dynamically ──────────────────

  public onDocumentTypeChange(docTypeId: string) {
    const doc = this.documentTypes.find(d => d.id === docTypeId);
    const ctrl = this.customerForm.get('governmentId');
    if (doc?.validationRegex) {
      // The displayed value is grouped into 4-character blocks (see
      // onGovernmentIdInput()) purely for readability — validate against the
      // ungrouped value so the bank's own stored validationRegex (written
      // without spaces, e.g. Aadhaar's ^\d{12}$) never has to know about
      // formatting, and never breaks for a document type this app didn't
      // anticipate needing spacing at all.
      const regex = new RegExp(doc.validationRegex);
      ctrl?.setValidators([
        Validators.required,
        Validators.maxLength(64),
        (control) => {
          const raw = (control.value || '').replace(/\s+/g, '');
          return !raw || regex.test(raw) ? null : { pattern: true };
        },
      ]);
      // Show placeholder from DB
      this.selectedDocPlaceholder = doc.placeholder ?? '';
    } else {
      ctrl?.setValidators([Validators.required, Validators.maxLength(64)]);
      this.selectedDocPlaceholder = '';
    }
    ctrl?.setValue('');
    ctrl?.updateValueAndValidity();
    this.cdr.detectChanges();
  }

  public selectedDocPlaceholder = '';

  // Groups the typed value into 4-character blocks (space-separated) as the
  // user types, matching the standard printed format of every common Indian
  // ID document (Aadhaar "1234 5678 9012", etc.) — purely a display mask;
  // onDocumentTypeChange()'s validator and _doCreate()'s submission both
  // strip the spaces back out before validating/sending.
  public onGovernmentIdInput(event: Event) {
    const input = event.target as HTMLInputElement;
    const raw = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const grouped = raw.match(/.{1,4}/g)?.join(' ') ?? raw;
    input.value = grouped;
    this.customerForm.get('governmentId')?.setValue(grouped);
  }

  // ── Submit ────────────────────────────────────────────────────────────────

  public submitCustomer() {
    this.customerForm.markAllAsTouched();
    if (this.customerForm.invalid) {
      this.msg.add({ severity: 'warn', summary: this.translate.instant('CUSTOMER_ONBOARD_MODAL.TOASTS.VALIDATION_ERROR_TITLE'), detail: this.translate.instant('CUSTOMER_ONBOARD_MODAL.TOASTS.VALIDATION_ERROR') });
      this.cdr.detectChanges();
      scrollToFirstInvalidField(this.modalBody?.nativeElement || document.body);
      return;
    }

    this.apiError = null;
    this.isSubmitting = true;

    // The server assigns the customer number (CIF) from the bank's range.
    // Reserving one here first used to burn a number per customer — a gap
    // in the CIF sequence every time — and the toast then announced the
    // reserved number while the member was saved under the next one.
    this._doCreate();
  }

  private _doCreate() {
    const val = this.customerForm.getRawValue();

    const selectedCountry = this.countries.find(c => c.code === val.countryCode);
    const selectedState   = this.states.find(s => s.id === val.stateId);
    const selectedTown    = this.towns.find(t => t.id === val.townId);
    const selectedTaluk   = this.taluks.find(t => t.id === val.talukId);
    const selectedVillage = this.villages.find(v => v.id === val.villageId);

    const payload: any = {
      // Absent unless the aid actually produced something, so a society
      // working in English stores a null column rather than an empty object.
      localizedNames:   this.localizedNames() ?? undefined,
      title:            val.title,
      firstName:        val.firstName.trim(),
      middleName:       val.middleName?.trim() || null,
      lastName:         val.lastName.trim(),
      guardianName:     val.guardianName?.trim() || null,
      dateOfBirth:      val.dateOfBirth,
      gender:           val.gender,
      maritalStatus:    val.maritalStatus,
      marriageDate:     val.marriageDate || null,
      occupation:       val.occupation || null,
      customerCategory: val.customerCategory,
      isNRI:            !!val.isNRI,
      phoneNumber:      `${val.phoneCode}${val.phoneNumber.trim()}`,
      alternatePhoneNumber: val.alternatePhoneNumber?.trim() || null,
      email:            val.email?.trim() || null,
      addressLine1:     val.addressLine1.trim(),
      addressLine2:     val.addressLine2?.trim() || null,
      country:          selectedCountry?.name ?? val.countryCode,
      state:            selectedState?.name   ?? '',
      city:             selectedTown?.name    ?? '',
      taluk:            selectedTaluk?.name   ?? null,
      village:          selectedVillage?.name ?? null,
      pinCode:          val.pinCode.trim(),
      governmentIdType: val.governmentIdType,
      // Display-only 4-character grouping (see onGovernmentIdInput()) is
      // stripped before it ever reaches the backend.
      governmentId:     val.governmentId?.toUpperCase().trim().replace(/\s+/g, ''),
      cKycNumber:       val.cKycNumber?.trim() || null,
      eKycNumber:       val.eKycNumber?.trim() || null,
      gstin:            val.gstin?.toUpperCase().trim() || null,
      panNumber:        val.panNumber?.toUpperCase().trim() || null,
      fatcaCrsStatus:   val.fatcaCrsStatus || 'PENDING',
      autoCreateSavingsAccount: !!val.autoCreateSavingsAccount,
      autoCreateShareAccount:   !!val.autoCreateShareAccount,
      bankId:           this.bankId,
      branchId:         this.branchId,
      documents:        this.documents,
    };

    // Bank-defined custom fields — validated server-side against this bank's own definitions
    if (this.hasCustomFields && val.customFields) {
      payload.metadata = customFieldsPayload(this.customFieldDefs, val.customFields);
    }

    this.http.post(`/banks/${this.bankId}/branches/${this.branchId}/customers`, payload)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSubmitting = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res: any) => {
          // Saved on this PC (no internet): the offline banner shows the
          // temporary receipt; the member is created when the line returns.
          if (res?.offline) {
            this.onCustomerCreated.emit(res);
            this.closeModal();
            return;
          }
          // The number the member was actually saved under.
          const customerNumber = res?.data?.customerNumber ?? null;
          let detail = customerNumber
            ? this.translate.instant('CUSTOMER_ONBOARD_MODAL.TOASTS.ONBOARDED_WITH_NUMBER', { number: customerNumber })
            : this.translate.instant('CUSTOMER_ONBOARD_MODAL.TOASTS.ONBOARDED');
          // KYC auto-verified immediately (no approver configured for this
          // branch) — the requested default accounts were opened right away
          // rather than waiting for a manual "New Account" click.
          // Requested default accounts that could not be opened — say which
          // and why, so nobody believes they exist.
          const skipped: { type: string; reason: string }[] = res.accountsSkipped || [];
          if (skipped.length) {
            this.msg.add({
              severity: 'warn', life: 12000,
              summary: this.translate.instant('CUSTOMER_ONBOARD_MODAL.TOASTS.ACCOUNTS_NOT_OPENED_TITLE'),
              detail: skipped.map((x) => this.translate.instant('CUSTOMER_ONBOARD_MODAL.TOASTS.ACCOUNT_NOT_OPENED', {
                type: this.translate.instant('DROPDOWN_VALUES.ACCOUNT_TYPES.' + x.type), reason: x.reason,
              })).join(' '),
            });
          }
          const opened: string[] = res.accountsAutoOpened || [];
          if (opened.length) {
            detail += ' ' + this.translate.instant('CUSTOMER_ONBOARD_MODAL.TOASTS.ACCOUNTS_AUTO_OPENED', { types: opened.join(' & ') });
          }
          this.msg.add({ severity: 'success', summary: this.translate.instant('CUSTOMER_ONBOARD_MODAL.TOASTS.ONBOARDED_TITLE'), detail });
          this.onCustomerCreated.emit(res.data || res);
          this.closeModal();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          const detail = m || this.translate.instant('CUSTOMER_ONBOARD_MODAL.TOASTS.FAILED');
          // A repeat found only at Create: go back to its step and mark the box.
          const field: string | undefined = err.error?.field;
          if (err.status === 409 && m && (field === 'governmentId' || field === 'panNumber')) {
            this.stepDirection = 'backward';
            this.currentStep = 2;
            this.cdr.detectChanges();
            setTimeout(() => { this.markTaken(field, m); this.cdr.detectChanges(); scrollToFirstInvalidField(this.modalBody?.nativeElement || document.body); });
            return;
          }
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail });
          this.apiError = detail;
          scrollContainerToTop(this.modalBody?.nativeElement);
        },
      });
  }

  public closeModal() {
    this.visible = false;
    this.visibleChange.emit(false);
    this.resetForm();
  }

  public isInvalid(field: string): boolean {
    const ctrl = this.customerForm.get(field);
    return !!(ctrl?.invalid && (ctrl.dirty || ctrl.touched));
  }

  /**
   * The validation message for a field, entirely in the user's language.
   *
   * The label is looked up rather than passed in: templates used to hand this
   * an English string, which produced "Title ಅಗತ್ಯವಿದೆ." on a Kannada form.
   */
  public errorMsg(field: string, label?: string): string {
    const ctrl = this.customerForm.get(field);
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
}
