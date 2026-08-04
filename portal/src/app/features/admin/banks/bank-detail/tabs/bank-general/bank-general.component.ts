import { Component, Input, Output, EventEmitter, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { scrollToFirstInvalidField } from '../../../../../../core/utils/form-scroll.util';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject, interval } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';

import { AppValidators } from '../../../../../../core/utils/app-validators.util';
import { ConfirmModalComponent } from '../../../../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { ButtonComponent }       from '../../../../../../shared/components/modals/button/button.component';
import { HasPermissionDirective } from '../../../../../../shared/directives/has-permission.directive';
import { DigitsOnlyDirective } from '../../../../../../shared/directives/digits-only.directive';
import { getFieldErrorMessage } from '../../../../../../shared/utils/validation.util';
import { RecordLockService } from '../../../../../../shared/services/record-lock.service';
import { GeographyService } from '../../../../../../shared/services/geography.service';
import { State, Town, Village } from '../../../../../../shared/models/geography.model';
@Component({
  selector: 'app-bank-general',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, TranslateModule, ConfirmModalComponent,ButtonComponent,HasPermissionDirective,DigitsOnlyDirective],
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

  private destroy$ = new Subject<void>();

  public isEditingBank: boolean = false;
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
  public filteredVillages: Village[] = [];
  public isLoadingCountries = false;
  public isLoadingStates    = false;
  public isLoadingCities    = false;
  public isLoadingVillages  = false;

  // bankCategory is set once at onboarding and immutable thereafter (see
  // BanksService.update()'s immutableFields) — display-only here.
  private readonly categoryLabels: Record<string, string> = {
    PUBLIC_SECTOR: 'Public Sector', PRIVATE_SECTOR: 'Private Sector', COOPERATIVE: 'Cooperative',
    REGIONAL_RURAL: 'Regional Rural', SMALL_FINANCE: 'Small Finance', PAYMENTS_BANK: 'Payments Bank',
  };
  public categoryLabel(value: string | null | undefined): string {
    if (!value) return this.translate.instant('BANK_DETAIL.GENERAL.NOT_PROVIDED');
    return this.categoryLabels[value] ?? value;
  }

  ngOnInit() {
    // Every maxLength/pattern here must mirror the backend's CreateBankDto
    // (api/src/modules/banks/dto/create-bank.dto.ts) — this form was
    // previously missing several of them entirely (addressLine1/2, city,
    // state had no length cap; hqPhone had no format check at all), which
    // meant invalid input only ever got caught after a round trip to the
    // server instead of inline.
    this.editBankForm = this.fb.group({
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
      village: [{ value: '', disabled: true }],
      postalCode: ['', [Validators.required, Validators.pattern(AppValidators.POSTAL_CODE_REGEX)]]
    });

    this.loadCountries();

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
    this.states = []; this.filteredCities = []; this.filteredVillages = [];
    stateCtrl?.setValue('');   stateCtrl?.disable();
    cityCtrl?.setValue('');    cityCtrl?.disable();
    villageCtrl?.setValue(''); villageCtrl?.disable();
    if (!countryCode) return;
    this.isLoadingStates = true;
    this.geoService.getStates(countryCode, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingStates = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (s) => { this.states = s; if (s.length) stateCtrl?.enable(); this.cdr.markForCheck(); } });
  }

  // Cascading Dropdown: State → City
  public onStateChange(stateId: string) {
    const cityCtrl    = this.editBankForm.get('city');
    const villageCtrl = this.editBankForm.get('village');
    this.filteredCities = []; this.filteredVillages = [];
    cityCtrl?.setValue('');    cityCtrl?.disable();
    villageCtrl?.setValue(''); villageCtrl?.disable();
    if (!stateId) return;
    this.isLoadingCities = true;
    this.geoService.getTowns(stateId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingCities = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (t) => { this.filteredCities = t; if (t.length) cityCtrl?.enable(); this.cdr.markForCheck(); } });
  }

  // Cascading Dropdown: City → Village (optional)
  public onCityChange(townId: string) {
    const villageCtrl = this.editBankForm.get('village');
    this.filteredVillages = [];
    villageCtrl?.setValue(''); villageCtrl?.disable();

    const town = this.filteredCities.find(t => t.id === townId);
    if (town?.pinCode) this.editBankForm.get('postalCode')?.setValue(town.pinCode);

    if (!townId) return;
    this.isLoadingVillages = true;
    this.geoService.getVillages(townId, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingVillages = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (v) => { this.filteredVillages = v; if (v.length) villageCtrl?.enable(); this.cdr.markForCheck(); } });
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
            hqEmail: this.bank.hqEmail,
            hqPhone: this.bank.hqPhone,
            addressLine1: this.bank.addressLine1,
            addressLine2: this.bank.addressLine2,
            postalCode: this.bank.postalCode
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
  // mirrors branch-general.component.ts's enterEditMode().
  private prefillGeography() {
    const patchCountry = (countries: any[]) => {
      this.countries = countries;
      const countryObj = countries.find(c => c.name === this.bank?.country);
      const countryCode = countryObj?.code ?? 'IN';
      this.editBankForm.patchValue({ countryCode });

      this.isLoadingStates = true;
      this.geoService.getStates(countryCode, true)
        .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingStates = false; this.cdr.markForCheck(); }))
        .subscribe({ next: (states) => {
          this.states = states;
          const stateObj = states.find(s => s.name === this.bank?.state);
          if (!stateObj) return;
          this.editBankForm.get('stateId')?.enable();
          this.editBankForm.patchValue({ stateId: stateObj.id });

          this.isLoadingCities = true;
          this.geoService.getTowns(stateObj.id, true)
            .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingCities = false; this.cdr.markForCheck(); }))
            .subscribe({ next: (towns) => {
              this.filteredCities = towns;
              const cityObj = towns.find(t => t.name === this.bank?.city);
              if (!cityObj) return;
              this.editBankForm.get('city')?.enable();
              this.editBankForm.patchValue({ city: cityObj.id });

              this.isLoadingVillages = true;
              this.geoService.getVillages(cityObj.id, true)
                .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingVillages = false; this.cdr.markForCheck(); }))
                .subscribe({ next: (villages) => {
                  this.filteredVillages = villages;
                  this.editBankForm.get('village')?.enable();
                  const villageObj = villages.find(v => v.name === this.bank?.village);
                  if (villageObj) this.editBankForm.patchValue({ village: villageObj.id });
                  this.cdr.markForCheck();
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

  public saveBankDetails() {
    if (this.editBankForm.invalid) {
      this.editBankForm.markAllAsTouched();
      this.cdr.detectChanges();
      scrollToFirstInvalidField(document.body);
      return;
    }
    this.isSavingBank = true;
    const vals = this.editBankForm.getRawValue();

    // Fall back to the bank's already-stored name (not the raw, possibly-empty
    // control value) when the cascade found no matching geography record —
    // e.g. an existing bank's city/state predates the geography master data
    // or was entered before this cascade existed. Without this fallback, a
    // stale city control (left disabled+empty because prefillGeography()
    // couldn't resolve it) would silently overwrite valid stored data with
    // an empty string on every save, since disabled controls skip Angular's
    // required-validator check entirely.
    const payload = {
      hqEmail: vals.hqEmail.trim(), hqPhone: vals.hqPhone.trim(),
      addressLine1: vals.addressLine1.trim(), addressLine2: vals.addressLine2?.trim() || null,
      country: this.countries.find(c => c.code === vals.countryCode)?.name || this.bank?.country || vals.countryCode,
      state:   this.states.find(s => s.id === vals.stateId)?.name || this.bank?.state || vals.stateId,
      city:    this.filteredCities.find(t => t.id === vals.city)?.name || this.bank?.city || vals.city,
      village: this.filteredVillages.find(v => v.id === vals.village)?.name || this.bank?.village || null,
      postalCode: vals.postalCode.trim(),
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

  public isFieldInvalid(form: FormGroup, fieldName: string): boolean {
    const control = form.get(fieldName);
    return !!(control && control.invalid && (control.dirty || control.touched));
  }

  public errorMsg(form: FormGroup, fieldName: string, label: string): string {
    return getFieldErrorMessage(form.get(fieldName), label, this.translate);
  }

}