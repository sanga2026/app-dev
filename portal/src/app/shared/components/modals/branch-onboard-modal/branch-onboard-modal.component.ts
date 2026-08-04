import {
  Component, OnInit, OnDestroy, OnChanges, SimpleChanges,
  Input, Output, EventEmitter, inject, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule, FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';

import { AppValidators } from '../../../../core/utils/app-validators.util';
import { DROPDOWN_OPTIONS } from '../../../../shared/constants/dropdown-options.constant';
import { GeographyService } from '../../../../shared/services/geography.service';
import { Country, State, Town, Village } from '../../../../shared/models/geography.model';
import { scrollToFirstInvalidField } from '../../../../core/utils/form-scroll.util';

import { DialogModule }      from 'primeng/dialog';
import { InputSwitchModule } from 'primeng/inputswitch';
import { ToastModule }       from 'primeng/toast';
import { WeeklyScheduleEditorComponent, WeeklySchedule } from '../../weekly-schedule-editor/weekly-schedule-editor.component';
import { DigitsOnlyDirective } from '../../../directives/digits-only.directive';
import { getFieldErrorMessage } from '../../../utils/validation.util';

@Component({
  selector: 'app-branch-onboard-modal',
  standalone: true,
  imports: [
    CommonModule, ReactiveFormsModule, FormsModule, TranslateModule,
    DialogModule, InputSwitchModule, ToastModule,
    WeeklyScheduleEditorComponent, DigitsOnlyDirective,
  ],
  changeDetection: ChangeDetectionStrategy.Default,
  templateUrl: './branch-onboard-modal.component.html',
})
export class BranchOnboardModalComponent implements OnInit, OnDestroy, OnChanges {
  @Input() visible = false;
  @Input() bankId!: string;

  @Output() visibleChange   = new EventEmitter<boolean>();
  @Output() onBranchCreated = new EventEmitter<any>();

  private fb     = inject(FormBuilder);
  private http   = inject(HttpClient);
  private msg    = inject(MessageService);
  private translate = inject(TranslateService);
  private cdr    = inject(ChangeDetectorRef);
  private geoSvc = inject(GeographyService);
  private destroy$ = new Subject<void>();

  // ── Wizard ──────────────────────────────────────────────────────────────
  currentStep = 0;
  readonly steps = [
    { label: 'Identity & Classification', icon: 'pi-id-card'    },
    { label: 'Geographic Location',       icon: 'pi-map-marker' },
    { label: 'Operations & Limits',       icon: 'pi-cog'        },
  ];

  // ── Forms ────────────────────────────────────────────────────────────────
  public branchForm!: FormGroup;
  public isSubmitting      = false;

  // ── Dropdowns ────────────────────────────────────────────────────────────
  public branchTypes  = DROPDOWN_OPTIONS.BRANCH_TYPES;
  public countryCodes = DROPDOWN_OPTIONS.COUNTRY_CODES;
  public tiers        = DROPDOWN_OPTIONS.TIERS;

  public countries:            Country[] = [];
  public branchStates:         State[]   = [];
  public filteredBranchCities: Town[]    = [];
  public filteredBranchVillages: Village[] = [];
  public isLoadingCountries  = false;
  public isLoadingStates     = false;
  public isLoadingCities     = false;
  public isLoadingVillages   = false;

  ngOnInit() {
    this.initForms();
    this.resetForm();
    this.loadCountries();
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['visible']?.currentValue === true) {
      this.currentStep  = 0;
      if (this.branchForm) this.resetForm();
    }
  }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  // ── Init ─────────────────────────────────────────────────────────────────

  private initForms() {
    this.branchForm = this.fb.group({
      // Step 1
      name:        ['', [Validators.required, Validators.minLength(3), Validators.maxLength(100)]],
      branchType:  ['RETAIL_BRANCH', Validators.required],
      openingDate: ['', Validators.required],
      tier:        ['URBAN', Validators.required],
      // Optional — a branch of a cooperative bank/credit society that isn't
      // a NEFT/RTGS participant has no IFSC at all. Format is still
      // enforced whenever a value IS entered.
      ifsc:        ['', [Validators.pattern(AppValidators.FULL_IFSC_REGEX)]],
      micrCode:    ['', [Validators.pattern(/^[0-9]{9}$/)]],
      swiftCode:   ['', [Validators.pattern(/^[A-Za-z0-9]{8}([A-Za-z0-9]{3})?$/)]],

      // Step 2
      phoneCode:   ['+91', Validators.required],
      phone:       ['', [Validators.required, Validators.pattern(AppValidators.MOBILE_REGEX)]],
      email:       ['', [Validators.pattern(AppValidators.EMAIL_REGEX), Validators.maxLength(150)]],
      addressLine1:['', [Validators.required, Validators.maxLength(255)]],
      addressLine2:['', Validators.maxLength(255)],
      countryCode: ['', Validators.required],
      stateId:     [{ value: '', disabled: true }, Validators.required],
      city:        [{ value: '', disabled: true }, Validators.required],
      village:     [{ value: '', disabled: true }],
      postalCode:  ['', [Validators.required, Validators.pattern(AppValidators.POSTAL_CODE_REGEX)]],

      // Step 3
      gstin:              [''],
      cashRetentionLimit: [null, [Validators.min(0)]],
      weeklySchedule:     [null as WeeklySchedule | null],
      isAtmAvailable:     [false],
    });
  }

  private resetForm() {
    this.branchForm?.reset({
      branchType: 'RETAIL_BRANCH', tier: 'URBAN',
      phoneCode: '+91', weeklySchedule: null, isAtmAvailable: false,
    });
    ['stateId','city','village'].forEach(f => {
      this.branchForm?.get(f)?.disable();
      this.branchForm?.get(f)?.setValue('');
    });
    this.branchStates = []; this.filteredBranchCities = []; this.filteredBranchVillages = [];
  }

  // ── Wizard navigation ────────────────────────────────────────────────────

  get stepFields(): string[][] {
    return [
      ['name','branchType','openingDate','tier','ifsc','micrCode','swiftCode'],
      ['phoneCode','phone','email','addressLine1','addressLine2','countryCode','stateId','city','postalCode'],
      [],
    ];
  }

  nextStep() {
    const fields = this.stepFields[this.currentStep];
    let invalid = false;
    fields.forEach(f => {
      const ctrl = this.branchForm.get(f);
      ctrl?.markAsTouched();
      if (ctrl?.invalid) invalid = true;
    });
    if (invalid) { this.cdr.detectChanges(); return; }
    if (this.currentStep < 2) { this.currentStep++; this.cdr.detectChanges(); }
  }

  prevStep() {
    if (this.currentStep > 0) { this.currentStep--; this.cdr.detectChanges(); }
  }

  getProgress(): number { return ((this.currentStep + 1) / 3) * 100; }

  // ── Geography cascade ────────────────────────────────────────────────────

  private loadCountries() {
    this.isLoadingCountries = true;
    this.geoSvc.getCountries(true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingCountries = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (c) => { this.countries = c; this.cdr.detectChanges(); } });
  }

  public onCountryChange(code: string) {
    const s = this.branchForm.get('stateId'); const c = this.branchForm.get('city'); const v = this.branchForm.get('village');
    this.branchStates = []; this.filteredBranchCities = []; this.filteredBranchVillages = [];
    s?.setValue(''); s?.disable(); c?.setValue(''); c?.disable(); v?.setValue(''); v?.disable();
    if (!code) return;
    this.isLoadingStates = true;
    this.geoSvc.getStates(code, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingStates = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (st) => { this.branchStates = st; if (st.length) s?.enable(); this.cdr.detectChanges(); } });
  }

  public onBranchStateChange(stateId: string) {
    const c = this.branchForm.get('city'); const v = this.branchForm.get('village');
    this.filteredBranchCities = []; this.filteredBranchVillages = [];
    c?.setValue(''); c?.disable(); v?.setValue(''); v?.disable();
    if (!stateId) return;
    this.isLoadingCities = true;
    this.geoSvc.getTowns(stateId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingCities = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (t) => { this.filteredBranchCities = t; if (t.length) c?.enable(); this.cdr.detectChanges(); } });
  }

  public onBranchCityChange(townId: string) {
    const v = this.branchForm.get('village');
    this.filteredBranchVillages = []; v?.setValue(''); v?.disable();

    const town = this.filteredBranchCities.find(t => t.id === townId);
    if (town?.pinCode) {
      this.branchForm.get('postalCode')?.setValue(town.pinCode);
    }

    if (!townId) return;
    this.isLoadingVillages = true;
    this.geoSvc.getVillages(townId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingVillages = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (vl) => { this.filteredBranchVillages = vl; if (vl.length) v?.enable(); this.cdr.detectChanges(); } });
  }

  public onBranchVillageChange(villageId: string) {
    const village = this.filteredBranchVillages.find(v => v.id === villageId);
    if (village?.pinCode) {
      this.branchForm.get('postalCode')?.setValue(village.pinCode);
    }
  }

  // ── Submit branch ─────────────────────────────────────────────────────────

  public submitBranch() {
    this.branchForm.markAllAsTouched();
    if (this.branchForm.invalid) {
      this.msg.add({ severity: 'warn', summary: this.translate.instant('BRANCH_ONBOARD_MODAL.TOASTS.VALIDATION_TITLE'), detail: this.translate.instant('BRANCH_ONBOARD_MODAL.TOASTS.VALIDATION') });
      this.cdr.detectChanges();
      scrollToFirstInvalidField(document.body);
      return;
    }
    this.isSubmitting = true;
    const vals = this.branchForm.getRawValue();

    const selectedCountry = this.countries.find(c => c.code === vals.countryCode);
    const selectedState   = this.branchStates.find(s => s.id === vals.stateId);
    const selectedCity    = this.filteredBranchCities.find(t => t.id === vals.city);
    const selectedVillage = this.filteredBranchVillages.find(v => v.id === vals.village);

    const payload = {
      name:         vals.name.trim(),
      branchType:   vals.branchType,
      openingDate:  vals.openingDate,
      ifsc:         vals.ifsc?.trim() ? vals.ifsc.toUpperCase().trim() : null,
      micrCode:     vals.micrCode?.toUpperCase().trim() || null,
      swiftCode:    vals.swiftCode?.toUpperCase().trim() || null,
      addressLine1: vals.addressLine1.trim(),
      addressLine2: vals.addressLine2?.trim() || null,
      country:      selectedCountry?.name ?? vals.countryCode,
      state:        selectedState?.name   ?? '',
      city:         selectedCity?.name    ?? vals.city,
      village:      selectedVillage?.name ?? null,
      postalCode:   vals.postalCode.trim(),
      phone:        `${vals.phoneCode}${vals.phone.trim()}`,
      email:        vals.email?.trim() || null,
      metadata: {
        tier:               vals.tier,
        gstin:              vals.gstin?.toUpperCase().trim() || null,
        cashRetentionLimit: vals.cashRetentionLimit || null,
        weeklySchedule:     vals.weeklySchedule,
        isAtmAvailable:     vals.isAtmAvailable,
      },
    };

    this.http.post(`/banks/${this.bankId}/branches`, payload)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSubmitting = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res: any) => {
          const branch = res.data || res;
          this.msg.add({ severity: 'success', summary: this.translate.instant('BRANCH_ONBOARD_MODAL.TOASTS.BRANCH_CREATED_TITLE'), detail: res.message || this.translate.instant('BRANCH_ONBOARD_MODAL.TOASTS.BRANCH_CREATED') });
          this.onBranchCreated.emit(branch);
          this.closeModal();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: m || this.translate.instant('BRANCH_ONBOARD_MODAL.TOASTS.FAILED') });
        },
      });
  }

  public closeModal() {
    this.visible = false;
    this.visibleChange.emit(false);
    this.currentStep = 0;
    this.resetForm();
  }

  public isInvalid(path: string): boolean {
    const ctrl = this.branchForm.get(path);
    return !!(ctrl?.invalid && (ctrl.dirty || ctrl.touched));
  }

  public errorMsg(path: string, label: string): string {
    const ctrl = this.branchForm.get(path);
    if (!ctrl?.errors) return '';
    if (ctrl.errors['pattern'] && !ctrl.errors['required']) {
      if (path.includes('ifsc'))       return 'Format: 4 letters + 0 + 6 alphanumeric (e.g. SBIN0001234).';
      if (path.includes('micr'))       return 'Must be exactly 9 digits.';
      if (path.includes('swift'))      return 'Must be 8 or 11 alphanumeric characters.';
      if (path.includes('phone'))      return 'Enter a valid 10-digit mobile number.';
      if (path.includes('email'))      return 'Enter a valid email address.';
      if (path.includes('postal'))     return 'Must be 6 digits (e.g. 560001).';
    }
    return getFieldErrorMessage(ctrl, label, this.translate);
  }
}
