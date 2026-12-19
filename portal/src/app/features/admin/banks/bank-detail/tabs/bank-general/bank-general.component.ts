import { Component, Input, Output, EventEmitter, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { scrollToFirstInvalidField } from '../../../../../../core/utils/form-scroll.util';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule, FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Observable, Subject, interval } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';

import { AppValidators } from '../../../../../../core/utils/app-validators.util';
import { InputSwitchModule } from 'primeng/inputswitch';
import { ConfirmModalComponent } from '../../../../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { ButtonComponent }       from '../../../../../../shared/components/ui/button/button.component';
import { HasPermissionDirective } from '../../../../../../shared/directives/has-permission.directive';
import { DigitsOnlyDirective } from '../../../../../../shared/directives/digits-only.directive';
import { getFieldErrorMessage } from '../../../../../../shared/utils/validation.util';
import { RecordLockService } from '../../../../../../shared/services/record-lock.service';
import { GeographyService } from '../../../../../../shared/services/geography.service';
import { State, Town, Taluk, Village } from '../../../../../../shared/models/geography.model';
import { SearchSelectComponent, SearchSelectOption } from '../../../../../../shared/components/ui/search-select/search-select.component';
import { ReferenceListService, DropdownOption } from '../../../../../../core/services/reference-list.service';
import { AuditTrailComponent } from '../../../../../../shared/components/ui/audit-trail/audit-trail.component';
import { AuthService } from '../../../../../auth/auth.service';
import { TooltipModule } from 'primeng/tooltip';
import { CurrenciesService } from '../../../../../../shared/services/currencies.service';
import { Currency } from '../../../../../../shared/models/currency.model';

@Component({
  selector: 'app-bank-general',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, InputSwitchModule, TranslateModule, ConfirmModalComponent,ButtonComponent,HasPermissionDirective,DigitsOnlyDirective,SearchSelectComponent,AuditTrailComponent,TooltipModule],
  templateUrl: './bank-general.component.html'
})
export class BankGeneralComponent implements OnInit {
  @Input() bank: any;
  @Input() currentLayout: string = 'standard';
  @Output() refreshData = new EventEmitter<void>(); // 🚀 Tells parent to refresh if needed

  private http = inject(HttpClient);
  private fb = inject(FormBuilder);
  private cdr = inject(ChangeDetectorRef);
  private messageService = inject(MessageService);
  private router = inject(Router);
  private translate = inject(TranslateService);
  private recordLockService = inject(RecordLockService);
  private geoService = inject(GeographyService);
  private referenceListSvc = inject(ReferenceListService);
  public authService = inject(AuthService);
  private currenciesService = inject(CurrenciesService);

  // Every profile field is editable (only the bank's own id is fixed).
  public currencies: Currency[] = [];
  public get currencyOptions(): SearchSelectOption[] {
    const list = this.currencies.map((c) => ({ value: c.code, label: `${c.code} — ${this.currenciesService.resolveLabel(c)}`, sublabel: c.symbol }));
    const cur = this.bank?.baseCurrency;
    if (cur && !list.some((o) => o.value === cur)) list.unshift({ value: cur, label: cur, sublabel: '' });
    return list;
  }
  public get timezoneOptions(): SearchSelectOption[] {
    const zones = ['Asia/Kolkata'];
    const cur = this.bank?.timezone;
    if (cur && !zones.includes(cur)) zones.unshift(cur);
    return zones.map((z) => ({ value: z, label: z }));
  }
  /** Currency or timezone changed: the save asks once more before sending. */
  public showMoneySettingsConfirm = false;

  private destroy$ = new Subject<void>();

  public isEditingBank: boolean = false;

  // ── Data & privacy: online transliteration ───────────────────────────────
  //
  // Whether this society is willing to send its members' names to Google so
  // the English-to-Kannada typing aid can use a trained model instead of the
  // offline rules. Off unless deliberately turned on, and the server enforces
  // that independently — this control only records the decision.
  /** Derived, never mirrored: one source of truth is the stored value. */
  public get onlineTransliteration(): boolean {
    return this.bank?.transliterationMode === 'ONLINE_GOOGLE';
  }
  public isSavingTransliteration = false;
  public showTransliterationModal = false;

  /**
   * Turning it OFF is immediate; turning it ON asks first.
   *
   * The asymmetry is the point: stopping data leaving needs no deliberation,
   * starting it does. The switch is put back visually until the answer comes,
   * so it never shows a state that is not yet true.
   */
  public onTransliterationToggle(checked: boolean): void {
    if (checked) {
      // Not yet — the modal decides, and the getter still reads the stored
      // value, so the switch springs back on its own until it is true.
      this.showTransliterationModal = true;
      this.cdr.detectChanges();
      return;
    }
    this.saveTransliterationMode('OFFLINE');
  }

  public confirmEnableOnlineTransliteration(): void {
    this.saveTransliterationMode('ONLINE_GOOGLE');
  }

  private saveTransliterationMode(mode: 'OFFLINE' | 'ONLINE_GOOGLE'): void {
    if (!this.bank?.id) return;
    this.isSavingTransliteration = true;
    this.http.patch<any>(`/banks/${this.bank.id}/transliteration-mode`, { mode })
      .pipe(finalize(() => {
        this.isSavingTransliteration = false;
        this.showTransliterationModal = false;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: (res) => {
          if (this.bank) this.bank.transliterationMode = mode;
          this.messageService.add({
            severity: 'success',
            summary: this.translate.instant('COMMON.SUCCESS'),
            detail: res?.message ?? '',
          });
        },
        error: (err) => {
          // The switch already shows what is stored, not what was asked for.
          this.messageService.add({
            severity: 'error',
            summary: this.translate.instant('COMMON.ERROR'),
            detail: err?.error?.message ?? this.translate.instant('COMMON.ERRORS.GENERIC'),
          });
        },
      });
  }
  public isSavingBank: boolean = false;
  public isDeletingBank: boolean = false;
  public showDeleteBankModal: boolean = false;
  public editBankForm!: FormGroup;

  // Geography from API — full cascade, same pattern as the onboarding
  // modal (banks.component.ts) and branch-general.component.ts, so editing
  // a bank's city/state forces a valid selection instead of free-text.
  public countries:        any[]     = [];
  public states:           State[]   = [];
  public filteredCities:   Town[]    = [];
  public filteredTaluks:   Taluk[]   = [];
  public filteredVillages: Village[] = [];
  public isLoadingCountries = false;
  public isLoadingStates    = false;
  public isLoadingCities    = false;
  public isLoadingVillages  = false;
  public isLoadingTaluks    = false;
  public get countryOptions(): SearchSelectOption[] {
    return this.countries.map((c) => ({ value: c.code, label: `${c.flag} ${c.name}` }));
  }
  public get stateOptions(): SearchSelectOption[] {
    return this.states.map((s) => ({ value: s.id, label: s.name }));
  }
  public get cityOptions(): SearchSelectOption[] {
    return this.filteredCities.map((t) => ({ value: t.id, label: t.name }));
  }
  public get talukOptions(): SearchSelectOption[] {
    return this.filteredTaluks.map((t) => ({ value: t.id, label: t.name }));
  }
  public get villageOptions(): SearchSelectOption[] {
    return this.filteredVillages.map((v) => ({ value: v.id, label: v.name }));
  }

  // bankCategory is set once at onboarding and immutable thereafter (see
  // BanksService.update()'s immutableFields) — display-only here, resolved
  // against the live Reference Data list (not a hardcoded map) so a renamed
  // or newly-added category never goes stale on this page.
  public bankCategories: DropdownOption[] = [];
  public categoryLabel(value: string | null | undefined): string {
    if (!value) return this.translate.instant('BANK_DETAIL.GENERAL.NOT_PROVIDED');
    return this.bankCategories.find((c) => c.value === value)?.label ?? value;
  }

  // Same upper bound the onboarding wizard applies to establishedDate — a
  // bank can't have been established in the future.
  public readonly today = new Date().toISOString().slice(0, 10);

  ngOnInit() {
    // Every maxLength/pattern here must mirror the backend's CreateBankDto
    // (api/src/modules/banks/dto/create-bank.dto.ts) — this form was
    // previously missing several of them entirely (addressLine1/2, city,
    // state had no length cap; hqPhone had no format check at all), which
    // meant invalid input only ever got caught after a round trip to the
    // server instead of inline.
    this.editBankForm = this.fb.group({
      // Neither name nor establishedDate is in BanksService's immutableFields
      // list — both are genuinely editable post-onboarding, just never had
      // form controls wired up here (name only ever appeared as a read-only
      // page-header title; establishedDate as a read-only metadata tile).
      name: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(255)]],
      establishedDate: [''],
      // Not in BanksService's immutableFields list (unlike the regulatory
      // identifiers on this page) — genuinely editable, just never had a
      // form control wired up before, so it silently had no way to be set
      // or corrected after onboarding.
      website: ['', [Validators.pattern(AppValidators.URL_REGEX), Validators.maxLength(255)]],
      hqEmail: ['', [Validators.required, Validators.pattern(AppValidators.EMAIL_REGEX), Validators.maxLength(100)]],
      // This form holds the full E.164 number directly (no separate
      // country-code control like the onboarding wizard has), so it's
      // validated against the same E.164 pattern the backend enforces.
      hqPhone: ['', [Validators.required, Validators.maxLength(20), Validators.pattern(/^\+?[1-9]\d{1,14}$/)]],
      addressLine1: ['', [Validators.required, Validators.maxLength(255)]],
      addressLine2: ['', Validators.maxLength(255)],
      countryCode: ['', Validators.required],
      stateId: [{ value: '', disabled: true }, Validators.required],
      city: [{ value: '', disabled: true }, Validators.required],
      taluk: [{ value: '', disabled: true }],
      village: [{ value: '', disabled: true }],
      postalCode: ['', [Validators.required, Validators.pattern(AppValidators.POSTAL_CODE_REGEX)]],
      registrationNumber: ['', [Validators.pattern(AppValidators.CIN_REGEX)]],
      taxIdentifier: ['', [Validators.pattern(AppValidators.TAX_ID_REGEX)]],
      ifscPrefix: ['', [Validators.pattern(AppValidators.IFSC_PREFIX_REGEX)]],
      rbiLicenseNumber: ['', [Validators.pattern(AppValidators.RBI_LICENSE_REGEX)]],
      swiftCode: ['', [Validators.pattern(AppValidators.SWIFT_CODE_REGEX)]],
      panNumber: ['', [Validators.pattern(AppValidators.PAN_REGEX)]],
      bankCategory: ['', Validators.required],
      baseCurrency: ['', Validators.required],
      timezone: ['', Validators.required],
    });
    this.currenciesService.getAll(true).pipe(takeUntil(this.destroy$))
      .subscribe({ next: (c) => { this.currencies = c; this.cdr.markForCheck(); } });

    this.loadCountries();
    this.loadPrimaryAdmin();
    this.referenceListSvc.options('BANK_CATEGORY').pipe(takeUntil(this.destroy$)).subscribe((opts) => { this.bankCategories = opts; this.cdr.markForCheck(); });

    // app-search-select has no native (change) event to bind in the template
    // — react to each control's own valueChanges instead. prefillGeography()
    // patches these same controls with {emitEvent:false} specifically so it
    // doesn't double-trigger this.
    this.editBankForm.get('countryCode')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((code) => this.onCountryChange(code));
    this.editBankForm.get('stateId')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((stateId) => this.onStateChange(stateId));
    this.editBankForm.get('city')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((townId) => this.onCityChange(townId));
    this.editBankForm.get('taluk')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((talukId) => this.onTalukChange(talukId));
    this.editBankForm.get('village')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((villageId) => this.onVillageChange(villageId));

    // Keep the edit lock alive while the form stays open.
    interval(180_000).pipe(takeUntil(this.destroy$)).subscribe(() => {
      if (this.isEditingBank) {
        this.recordLockService.heartbeat('banks', this.bank.id, this.bank.name)
          .pipe(takeUntil(this.destroy$))
          .subscribe({ error: () => {} });
      }
    });
  }

  private loadCountries() {
    this.isLoadingCountries = true;
    this.geoService.getCountries(true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingCountries = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (c) => { this.countries = c; this.cdr.markForCheck(); } });
  }

  // Cascading Dropdown: Country → State
  public onCountryChange(countryCode: string) {
    const stateCtrl   = this.editBankForm.get('stateId');
    const cityCtrl    = this.editBankForm.get('city');
    const villageCtrl = this.editBankForm.get('village');
    this.states = []; this.filteredCities = []; this.filteredTaluks = []; this.filteredVillages = [];
    stateCtrl?.setValue('');   stateCtrl?.disable();
    cityCtrl?.setValue('');    cityCtrl?.disable();
    this.resetTaluk();
    villageCtrl?.setValue(''); villageCtrl?.disable();
    if (!countryCode) return;
    this.isLoadingStates = true;
    this.geoService.getStates(countryCode, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingStates = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (s) => { this.states = s; if (s.length) stateCtrl?.enable(); if (s.length === 1) stateCtrl?.setValue(s[0].id); this.cdr.markForCheck(); } });
  }

  // Cascading Dropdown: State → City
  public onStateChange(stateId: string) {
    const cityCtrl    = this.editBankForm.get('city');
    const villageCtrl = this.editBankForm.get('village');
    this.filteredCities = []; this.filteredTaluks = []; this.filteredVillages = [];
    cityCtrl?.setValue('');    cityCtrl?.disable();
    this.resetTaluk();
    villageCtrl?.setValue(''); villageCtrl?.disable();
    if (!stateId) return;
    this.isLoadingCities = true;
    this.geoService.getTowns(stateId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingCities = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (t) => { this.filteredCities = t; if (t.length) cityCtrl?.enable(); if (t.length === 1) cityCtrl?.setValue(t[0].id); this.cdr.markForCheck(); } });
  }

  private resetTaluk() {
    const talukCtrl = this.editBankForm.get('taluk');
    this.filteredTaluks = [];
    talukCtrl?.setValue('', { emitEvent: false }); talukCtrl?.disable({ emitEvent: false });
    talukCtrl?.clearValidators(); talukCtrl?.updateValueAndValidity({ emitEvent: false });
  }

  // Cascading Dropdown: District → Taluk → Village. Taluk is required only
  // when the district has taluks on file; a single option is chosen for you.
  public onCityChange(townId: string) {
    const villageCtrl = this.editBankForm.get('village');
    const talukCtrl   = this.editBankForm.get('taluk');
    this.filteredVillages = [];
    villageCtrl?.setValue(''); villageCtrl?.disable();
    this.resetTaluk();

    const town = this.filteredCities.find(t => t.id === townId);
    if (town?.pinCode) this.editBankForm.get('postalCode')?.setValue(town.pinCode);

    if (!townId) return;
    this.isLoadingTaluks = true;
    this.geoService.getTaluks(townId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingTaluks = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (tl) => {
        this.filteredTaluks = tl;
        if (tl.length) { talukCtrl?.setValidators(Validators.required); talukCtrl?.enable(); }
        if (tl.length === 1) talukCtrl?.setValue(tl[0].id);
        this.cdr.markForCheck();
      } });
  }

  public onTalukChange(talukId: string) {
    const villageCtrl = this.editBankForm.get('village');
    this.filteredVillages = [];
    villageCtrl?.setValue(''); villageCtrl?.disable();
    const taluk = this.filteredTaluks.find(t => t.id === talukId);
    if (taluk?.pinCode) this.editBankForm.get('postalCode')?.setValue(taluk.pinCode);
    if (!talukId) return;
    this.isLoadingVillages = true;
    this.geoService.getTalukVillages(talukId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingVillages = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (v) => { this.filteredVillages = v; if (v.length) villageCtrl?.enable(); if (v.length === 1) villageCtrl?.setValue(v[0].id); this.cdr.markForCheck(); } });
  }

  public onVillageChange(villageId: string) {
    const village = this.filteredVillages.find(v => v.id === villageId);
    if (village?.pinCode) this.editBankForm.get('postalCode')?.setValue(village.pinCode);
  }

  ngOnDestroy() {
    if (this.isEditingBank && this.bank?.id) {
      this.recordLockService.release('banks', this.bank.id).subscribe({ error: () => {} });
    }
    this.destroy$.next();
    this.destroy$.complete();
  }

  public toggleEditBankMode() {
    this.recordLockService.acquire('banks', this.bank.id, this.bank.name)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          this.editBankForm.patchValue({
            name: this.bank.name || '',
            establishedDate: this.bank.establishedDate ? this.bank.establishedDate.slice(0, 10) : '',
            website: this.bank.website || '',
            hqEmail: this.bank.hqEmail,
            hqPhone: this.bank.hqPhone,
            addressLine1: this.bank.addressLine1,
            addressLine2: this.bank.addressLine2,
            postalCode: this.bank.postalCode,
            registrationNumber: this.bank.registrationNumber || '',
            taxIdentifier: this.bank.taxIdentifier || '',
            ifscPrefix: this.bank.ifscPrefix || '',
            rbiLicenseNumber: this.bank.rbiLicenseNumber || '',
            swiftCode: this.bank.swiftCode || '',
            panNumber: this.bank.panNumber || '',
            bankCategory: this.bank.bankCategory || '',
            baseCurrency: this.bank.baseCurrency || 'INR',
            timezone: this.bank.timezone || 'Asia/Kolkata',
          });
          this.isEditingBank = true;
          this.prefillGeography();
          this.cdr.detectChanges();
        },
        error: (err) => this.messageService.add({
          severity: 'error',
          summary: this.translate.instant('COMMON.ERROR'),
          detail: err?.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED'),
        }),
      });
  }

  // Resolves the bank's stored country/state/city/village NAME strings back
  // to their geography IDs so the cascade dropdowns can pre-select them —
  // mirrors branch-general.component.ts's enterEditMode(). Every patch here
  // uses emitEvent:false — this whole cascade is resolved manually, so
  // letting these patches also fire the onCountryChange/onStateChange/
  // onCityChange valueChanges subscriptions (wired for live user
  // interaction) would kick off a second, redundant fetch chain per level
  // and race to clear the very value being set here.
  private loadPrefillVillages(source: Observable<Village[]>) {
    this.isLoadingVillages = true;
    source
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingVillages = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (villages) => {
        this.filteredVillages = villages;
        this.editBankForm.get('village')?.enable({ emitEvent: false });
        const villageObj = villages.find(v => v.name === this.bank?.village);
        if (villageObj) this.editBankForm.patchValue({ village: villageObj.id }, { emitEvent: false });
        this.cdr.markForCheck();
      }});
  }

  private prefillGeography() {
    const patchCountry = (countries: any[]) => {
      this.countries = countries;
      const countryObj = countries.find(c => c.name === this.bank?.country);
      const countryCode = countryObj?.code ?? 'IN';
      this.editBankForm.patchValue({ countryCode }, { emitEvent: false });

      this.isLoadingStates = true;
      this.geoService.getStates(countryCode, true)
        .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingStates = false; this.cdr.markForCheck(); }))
        .subscribe({ next: (states) => {
          this.states = states;
          const stateObj = states.find(s => s.name === this.bank?.state);
          if (!stateObj) return;
          this.editBankForm.get('stateId')?.enable();
          this.editBankForm.patchValue({ stateId: stateObj.id }, { emitEvent: false });

          this.isLoadingCities = true;
          this.geoService.getTowns(stateObj.id, true)
            .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingCities = false; this.cdr.markForCheck(); }))
            .subscribe({ next: (towns) => {
              this.filteredCities = towns;
              const cityObj = towns.find(t => t.name === this.bank?.city);
              if (!cityObj) return;
              this.editBankForm.get('city')?.enable();
              this.editBankForm.patchValue({ city: cityObj.id }, { emitEvent: false });

              this.isLoadingTaluks = true;
              this.geoService.getTaluks(cityObj.id, true)
                .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingTaluks = false; this.cdr.markForCheck(); }))
                .subscribe({ next: (taluks) => {
                  this.filteredTaluks = taluks;
                  const talukCtrl = this.editBankForm.get('taluk');
                  // District has no taluks yet → villages hang straight off it.
                  if (!taluks.length) {
                    this.loadPrefillVillages(this.geoService.getVillages(cityObj.id, true));
                    return;
                  }
                  talukCtrl?.setValidators(Validators.required); talukCtrl?.enable({ emitEvent: false });
                  const talukObj = taluks.find(t => t.name === this.bank?.taluk) ?? (taluks.length === 1 ? taluks[0] : undefined);
                  if (!talukObj) { this.cdr.markForCheck(); return; }
                  this.editBankForm.patchValue({ taluk: talukObj.id }, { emitEvent: false });
                  this.loadPrefillVillages(this.geoService.getTalukVillages(talukObj.id, true));
                }});
            }});
        }});
    };

    if (this.countries.length) {
      patchCountry(this.countries);
    } else {
      this.isLoadingCountries = true;
      this.geoService.getCountries(true)
        .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingCountries = false; this.cdr.markForCheck(); }))
        .subscribe({ next: patchCountry });
    }
  }

  public cancelEditBankMode() {
    this.isEditingBank = false;
    this.recordLockService.release('banks', this.bank.id).pipe(takeUntil(this.destroy$)).subscribe({ error: () => {} });
  }

  public saveBankDetails(confirmed = false) {
    if (this.editBankForm.invalid) {
      this.editBankForm.markAllAsTouched();
      this.cdr.detectChanges();
      scrollToFirstInvalidField(document.body);
      return;
    }
    const raw = this.editBankForm.getRawValue();
    const moneyChanged = raw.baseCurrency !== (this.bank.baseCurrency || 'INR') || raw.timezone !== (this.bank.timezone || 'Asia/Kolkata');
    if (moneyChanged && !confirmed) { this.showMoneySettingsConfirm = true; this.cdr.detectChanges(); return; }
    this.showMoneySettingsConfirm = false;
    this.isSavingBank = true;
    const vals = this.editBankForm.getRawValue();
    const up = (v: string | null | undefined) => (v && v.trim() ? v.trim().toUpperCase() : null);

    // Fall back to the bank's already-stored name (not the raw, possibly-empty
    // control value) when the cascade found no matching geography record —
    // e.g. an existing bank's city/state predates the geography master data
    // or was entered before this cascade existed. Without this fallback, a
    // stale city control (left disabled+empty because prefillGeography()
    // couldn't resolve it) would silently overwrite valid stored data with
    // an empty string on every save, since disabled controls skip Angular's
    // required-validator check entirely.
    const payload = {
      name: vals.name.trim(),
      establishedDate: vals.establishedDate || null,
      website: vals.website?.trim() || null,
      hqEmail: vals.hqEmail.trim(), hqPhone: vals.hqPhone.trim(),
      addressLine1: vals.addressLine1.trim(), addressLine2: vals.addressLine2?.trim() || null,
      country: this.countries.find(c => c.code === vals.countryCode)?.name || this.bank?.country || vals.countryCode,
      state:   this.states.find(s => s.id === vals.stateId)?.name || this.bank?.state || vals.stateId,
      city:    this.filteredCities.find(t => t.id === vals.city)?.name || this.bank?.city || vals.city,
      taluk:   this.filteredTaluks.find(t => t.id === vals.taluk)?.name || (this.filteredTaluks.length ? null : this.bank?.taluk) || null,
      village: this.filteredVillages.find(v => v.id === vals.village)?.name || this.bank?.village || null,
      postalCode: vals.postalCode.trim(),
      registrationNumber: up(vals.registrationNumber),
      taxIdentifier: up(vals.taxIdentifier),
      ifscPrefix: up(vals.ifscPrefix),
      rbiLicenseNumber: up(vals.rbiLicenseNumber),
      swiftCode: up(vals.swiftCode),
      panNumber: up(vals.panNumber),
      bankCategory: vals.bankCategory,
      baseCurrency: vals.baseCurrency,
      timezone: vals.timezone,
    };

    this.http.patch(`/banks/${this.bank.id}/update`, payload)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSavingBank = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res: any) => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: res.message || this.translate.instant('BANK_DETAIL.TOASTS.UPDATED') });
          this.refreshData.emit(); // Tell parent to fetch fresh data
          this.isEditingBank = false;
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') })
      });
  }

  public confirmDeleteBank() { this.showDeleteBankModal = true; }

  public executeDeleteBank() {
    this.isDeletingBank = true;
    this.http.delete(`/banks/${this.bank.id}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isDeletingBank = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('BANK_DETAIL.TOASTS.TERMINATED'), detail: this.translate.instant('BANK_DETAIL.TOASTS.DELETED') });
          this.showDeleteBankModal = false;
          setTimeout(() => this.router.navigate(['/banks']), 1000);
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') })
      });
  }

  // ── Bank Admin identity lookup — see BanksService.getPrimaryAdmin()'s own
  // doc comment for exactly why this exists (a deliberately narrow carve-
  // out of the Support-Access-grant requirement, for the one scenario where
  // that requirement itself becomes an unbreakable deadlock: a bank admin
  // whose welcome email never arrived can't log in to approve the grant a
  // Platform Owner would otherwise need just to find them). Gated by
  // 'banks':'viewAdmin', not 'users':'read' — only fetched when the current
  // role actually holds it, so a role without it never even sees a loading
  // spinner for data it can't have. ──────────────────────────────────────
  public primaryAdmin: any = null;
  public loadingPrimaryAdmin = false;
  public isResendingWelcome = false;
  public isResettingPassword = false;

  private loadPrimaryAdmin() {
    if (!this.bank?.id || !this.authService.hasPermission('banks', 'viewAdmin')) return;
    this.loadingPrimaryAdmin = true;
    this.http.get<any>(`/banks/${this.bank.id}/primary-admin`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loadingPrimaryAdmin = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => { this.primaryAdmin = r.data ?? null; this.cdr.detectChanges(); },
        error: () => { this.primaryAdmin = null; this.cdr.detectChanges(); },
      });
  }


  public resendAdminWelcome() {
    if (!this.bank?.id) return;
    this.isResendingWelcome = true;
    this.http.post(`/banks/${this.bank.id}/primary-admin/resend-welcome`, {})
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isResendingWelcome = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res: any) => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('BANK_DETAIL.GENERAL.ADMIN_CARD.RESENT_TITLE'), detail: res?.message || this.translate.instant('BANK_DETAIL.GENERAL.ADMIN_CARD.RESENT_DETAIL') });
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') }),
      });
  }

  public resetAdminPassword() {
    if (!this.bank?.id) return;
    this.isResettingPassword = true;
    this.http.post(`/banks/${this.bank.id}/primary-admin/reset-password`, {})
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isResettingPassword = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res: any) => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('BANK_DETAIL.GENERAL.ADMIN_CARD.RESET_TITLE'), detail: res?.message || this.translate.instant('BANK_DETAIL.GENERAL.ADMIN_CARD.RESET_DETAIL') });
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') }),
      });
  }

  public isFieldInvalid(form: FormGroup, fieldName: string): boolean {
    const control = form.get(fieldName);
    return !!(control && control.invalid && (control.dirty || control.touched));
  }

  public errorMsg(form: FormGroup, fieldName: string, label: string): string {
    return getFieldErrorMessage(form.get(fieldName), label, this.translate);
  }

}