import { Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { scrollToFirstInvalidField } from '../../../core/utils/form-scroll.util';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { InputSwitchModule } from 'primeng/inputswitch';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';

import { GeographyService } from '../../../shared/services/geography.service';
import { Country, State, Town, Taluk, Village } from '../../../shared/models/geography.model';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';
import { HttpClient } from '@angular/common/http';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';

type GeoTab = 'countries' | 'states' | 'towns' | 'taluks' | 'villages';

/** Generic helper to build status-toggle button classes */
const TOGGLE_ON  = 'bg-green-500 dark:bg-green-600';
const TOGGLE_OFF = 'bg-slate-300 dark:bg-slate-700';

@Component({
  selector: 'app-geography',
  standalone: true,
  imports: [
    CommonModule, FormsModule, ReactiveFormsModule, TranslateModule,
    InputSwitchModule,
    HasPermissionDirective, LoadingSkeletonComponent, ConfirmModalComponent, RecordCountComponent,
    InfiniteScrollDirective, SearchSelectComponent, ButtonComponent, ModalShellComponent,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './geography.component.html',
})
export class GeographyComponent implements OnInit, OnDestroy {
  private geoService     = inject(GeographyService);
  private http           = inject(HttpClient);
  private messageService = inject(MessageService);
  private translate = inject(TranslateService);
  private fb             = inject(FormBuilder);
  private globalSettings = inject(GlobalSettingsService);
  readonly cdr           = inject(ChangeDetectorRef);
  private destroy$       = new Subject<void>();

  readonly pageSize = this.globalSettings.getDefaultPageSize();
  visibleCount = this.pageSize;
  get hasMoreVisible(): boolean { return this.visibleCount < this.filtered().length; }
  loadMoreVisible() {
    this.visibleCount = Math.min(this.visibleCount + this.pageSize, this.filtered().length);
    this.cdr.markForCheck();
  }

  activeTab: GeoTab = 'countries';
  tabs = [
    { key: 'countries' as GeoTab, label: 'GEOGRAPHY.COUNTRIES', icon: 'pi-globe'      },
    { key: 'states'    as GeoTab, label: 'GEOGRAPHY.STATES',    icon: 'pi-map-marker' },
    { key: 'towns'     as GeoTab, label: 'GEOGRAPHY.TOWNS',     icon: 'pi-building'   },
    { key: 'taluks'    as GeoTab, label: 'GEOGRAPHY.TALUKS',    icon: 'pi-sitemap'    },
    { key: 'villages'  as GeoTab, label: 'GEOGRAPHY.VILLAGES',  icon: 'pi-home'       },
  ];

  allCountries = signal<Country[]>([]);  // always loaded for cascade dropdowns
  countries    = signal<Country[]>([]);
  states       = signal<State[]>([]);
  towns        = signal<Town[]>([]);
  taluks       = signal<Taluk[]>([]);
  villages     = signal<Village[]>([]);
  filtered     = signal<any[]>([]);
  loading      = signal(false);
  saving       = signal(false);
  deleting     = signal(false);

  selectedCountryCode = '';
  selectedStateId     = '';
  selectedTownId      = '';
  selectedTalukId     = '';

  showDialog      = false;
  showDeleteModal = false;
  editingItem: any  = null;
  deletingItem: any = null;

  searchQuery  = '';
  activeStatus = 'ALL';

  readonly statusFilters = [
    { label: 'GEOGRAPHY.STATUS_ALL', value: 'ALL' },
    { label: 'COMMON.ACTIVE', value: 'active' },
    { label: 'COMMON.INACTIVE', value: 'inactive' },
  ];

  get statusSelectOptions(): SearchSelectOption[] {
    return this.statusFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }

  get countryFilterOptions(): SearchSelectOption[] {
    return this.allCountries().map((c) => ({ value: c.code, label: `${c.flag} ${c.name}` }));
  }
  get stateFilterOptions(): SearchSelectOption[] {
    return this.states().map((s) => ({ value: s.id, label: s.name }));
  }
  get townFilterOptions(): SearchSelectOption[] {
    return this.towns().map((t) => ({ value: t.id, label: t.name }));
  }
  get talukFilterOptions(): SearchSelectOption[] {
    return this.taluks().map((t) => ({ value: t.id, label: t.name }));
  }

  // Forms per entity
  countryForm = this.fb.group({
    code: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(2)]],
    name: ['', Validators.required],
    dialCode: [''], currencyCode: [''], flag: [''], isActive: [true],
  });
  stateForm   = this.fb.group({ name: ['', Validators.required], code: [''], isActive: [true] });
  townForm    = this.fb.group({ name: ['', Validators.required], pinCode: [''], isActive: [true] });
  talukForm   = this.fb.group({ name: ['', Validators.required], pinCode: [''], isActive: [true] });
  villageForm = this.fb.group({ name: ['', Validators.required], pinCode: [''], isActive: [true] });

  // Returns the currently active form group (typed as FormGroup for template safety)
  getActiveForm() {
    switch (this.activeTab) {
      case 'states':   return this.stateForm;
      case 'towns':    return this.townForm;
      case 'taluks':   return this.talukForm;
      case 'villages': return this.villageForm;
      default:         return this.countryForm;
    }
  }
  // Keep getter for TS class usage
  get activeForm() { return this.getActiveForm(); }

  isNameInvalid() {
    const form = this.getActiveForm();
    const c = (form as any).get('name');
    return !!(c?.invalid && c.touched);
  }

  tabLabel()  {
    const key = { countries: 'COUNTRIES', states: 'STATES', towns: 'TOWNS', taluks: 'TALUKS', villages: 'VILLAGES' }[this.activeTab];
    return this.translate.instant('GEOGRAPHY_PAGE.TAB_SINGULAR.' + key);
  }
  tabIcon()   { return { countries:'pi-globe', states:'pi-map-marker', towns:'pi-building', taluks:'pi-sitemap', villages:'pi-home' }[this.activeTab]; }
  parentLabel() {
    const key = { states: 'STATES', towns: 'TOWNS', taluks: 'TALUKS', villages: 'VILLAGES' }[this.activeTab as 'states'|'towns'|'taluks'|'villages'];
    return key ? this.translate.instant('GEOGRAPHY_PAGE.PARENT_SINGULAR.' + key) : '';
  }

  canAddCurrent() {
    if (this.activeTab === 'states')   return !!this.selectedCountryCode;
    if (this.activeTab === 'towns')    return !!this.selectedStateId;
    if (this.activeTab === 'taluks')   return !!this.selectedTownId;
    if (this.activeTab === 'villages') return !!this.selectedTalukId;
    return true;
  }
  canSeeList() {
    if (this.activeTab === 'states')   return !!this.selectedCountryCode;
    if (this.activeTab === 'towns')    return !!this.selectedStateId;
    if (this.activeTab === 'taluks')   return !!this.selectedTownId;
    if (this.activeTab === 'villages') return !!this.selectedTalukId;
    return true;
  }

  ngOnInit() { this.loadTab('countries'); }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  hasActiveFilters(): boolean {
    return !!this.searchQuery || this.activeStatus !== 'ALL';
  }

  clearFilters() {
    this.searchQuery = '';
    this.activeStatus = 'ALL';
    this.applyFilter();
  }

  loadTab(tab: GeoTab) {
    this.activeTab   = tab;
    this.searchQuery = '';
    this.activeStatus = 'ALL';
    if (this.allCountries().length === 0) this.loadAllCountries();
    this.filtered.set([]);
    if (tab === 'countries') this.loadCountries();
    else this.refreshActiveTab();
    this.cdr.detectChanges();
  }

  /** Manual-refresh entry point for the record-count icon — re-runs
   * whichever fetch actually backs the currently active tab's list, same
   * dispatch already used after save/delete elsewhere in this component. */
  refreshActiveTab() {
    if (this.activeTab !== 'countries' && this.walkDownSingles()) return;
    if (this.activeTab === 'countries')    this.loadCountries();
    else if (this.activeTab === 'states')  this.onCountryChange();
    else if (this.activeTab === 'towns')   this.onStateChange();
    else if (this.activeTab === 'taluks')  this.onTownChange();
    else                                    this.loadVillages();
  }

  /** Opening a deeper tab directly: fill in the first empty filter level when
   * it has exactly one choice (India → Karnataka → Belagavi → Mudalgi), which
   * then walks on down. Returns true when it started that walk. */
  private walkDownSingles(): boolean {
    const deeper = (lvl: GeoTab[]) => lvl.includes(this.activeTab);
    if (!this.selectedCountryCode) {
      if (this.allCountries().length !== 1) return false;
      this.selectedCountryCode = this.allCountries()[0].code; this.onCountryChange(); return true;
    }
    if (!this.selectedStateId && deeper(['towns', 'taluks', 'villages']) && this.states().length === 1) {
      this.selectedStateId = this.states()[0].id; this.onStateChange(); return true;
    }
    if (!this.selectedTownId && deeper(['taluks', 'villages']) && this.towns().length === 1) {
      this.selectedTownId = this.towns()[0].id; this.onTownChange(); return true;
    }
    if (!this.selectedTalukId && this.activeTab === 'villages' && this.taluks().length === 1) {
      this.selectedTalukId = this.taluks()[0].id; this.loadVillages(); return true;
    }
    return false;
  }

  loadAllCountries() {
    this.geoService.getCountries(false).subscribe({ next: (d) => {
      this.allCountries.set(d);
      // Only one country kept → pick it, and walk down the levels that also have just one.
      if (d.length === 1 && !this.selectedCountryCode && this.activeTab !== 'countries') { this.selectedCountryCode = d[0].code; this.onCountryChange(); }
      this.cdr.detectChanges();
    } });
  }

  loadCountries() {
    this.loading.set(true);
    this.geoService.getCountries(false).subscribe({
      next: (d) => { this.countries.set(d); this.applyFilter(); this.loading.set(false); this.cdr.detectChanges(); },
      error: () => { this.loading.set(false); this.cdr.detectChanges(); },
    });
  }

  onCountryChange() {
    this.states.set([]); this.towns.set([]); this.taluks.set([]); this.villages.set([]);
    this.selectedStateId = ''; this.selectedTownId = ''; this.selectedTalukId = '';
    this.filtered.set([]);
    if (this.selectedCountryCode) {
      this.loading.set(true);
      this.geoService.getStates(this.selectedCountryCode, false).subscribe({
        next: (d) => {
          this.states.set(d); this.applyFilter(); this.loading.set(false);
          if (d.length === 1 && this.activeTab !== 'states') { this.selectedStateId = d[0].id; this.onStateChange(); }
          this.cdr.detectChanges();
        },
        error: () => { this.loading.set(false); this.cdr.detectChanges(); },
      });
    }
    this.cdr.detectChanges();
  }

  onStateChange() {
    this.towns.set([]); this.taluks.set([]); this.villages.set([]);
    this.selectedTownId = ''; this.selectedTalukId = '';
    this.filtered.set([]);
    if (this.selectedStateId) {
      this.loading.set(true);
      this.geoService.getTowns(this.selectedStateId, false).subscribe({
        next: (d) => {
          this.towns.set(d); this.applyFilter(); this.loading.set(false);
          if (d.length === 1 && ['taluks', 'villages'].includes(this.activeTab)) { this.selectedTownId = d[0].id; this.onTownChange(); }
          this.cdr.detectChanges();
        },
        error: () => { this.loading.set(false); this.cdr.detectChanges(); },
      });
    }
    this.cdr.detectChanges();
  }

  onTownChange() {
    this.taluks.set([]); this.villages.set([]);
    this.selectedTalukId = '';
    this.filtered.set([]);
    if (this.selectedTownId) {
      this.loading.set(true);
      this.geoService.getTaluks(this.selectedTownId, false).subscribe({
        next: (d) => {
          this.taluks.set(d); this.applyFilter(); this.loading.set(false);
          if (d.length === 1 && this.activeTab === 'villages') { this.selectedTalukId = d[0].id; this.loadVillages(); }
          this.cdr.detectChanges();
        },
        error: () => { this.loading.set(false); this.cdr.detectChanges(); },
      });
    }
    this.cdr.detectChanges();
  }

  loadVillages() {
    if (!this.selectedTalukId) return;
    this.loading.set(true);
    this.geoService.getTalukVillages(this.selectedTalukId, false).subscribe({
      next: (d) => { this.villages.set(d); this.applyFilter(); this.loading.set(false); this.cdr.detectChanges(); },
      error: () => { this.loading.set(false); this.cdr.detectChanges(); },
    });
  }

  getCurrentList(): any[] {
    switch (this.activeTab) {
      case 'countries': return this.countries();
      case 'states':    return this.states();
      case 'towns':     return this.towns();
      case 'taluks':    return this.taluks();
      case 'villages':  return this.villages();
    }
  }

  applyFilter() {
    let list = this.getCurrentList();
    if (this.activeStatus === 'active')   list = list.filter(i => i.isActive);
    if (this.activeStatus === 'inactive') list = list.filter(i => !i.isActive);
    if (this.searchQuery.trim()) {
      const q = this.searchQuery.toLowerCase();
      list = list.filter(i => i.name?.toLowerCase().includes(q) || i.code?.toLowerCase().includes(q) || i.pinCode?.includes(q));
    }
    this.filtered.set(list);
    this.visibleCount = this.pageSize;
    this.cdr.detectChanges();
  }

  openDialog(item?: any) {
    this.editingItem = item ?? null;
    this.activeForm.reset({ isActive: true });
    if (item) {
      this.activeForm.patchValue(item);
      if (this.activeTab === 'countries') this.countryForm.get('code')?.disable();
    } else {
      if (this.activeTab === 'countries') this.countryForm.get('code')?.enable();
    }
    this.showDialog = true;
    this.cdr.detectChanges();
  }

  save() {
    if (this.activeForm.invalid) { this.activeForm.markAllAsTouched(); this.cdr.detectChanges(); scrollToFirstInvalidField(document.body); return; }
    this.saving.set(true);
    const val = this.activeForm.getRawValue();
    // Create DTOs don't accept isActive (new records default to active) — only send it on update.
    const { isActive, ...createVal } = val as any;

    let obs: any;
    switch (this.activeTab) {
      case 'countries':
        obs = this.editingItem
          ? this.geoService.updateCountry(this.editingItem.code, val as any)
          : this.geoService.createCountry(createVal);
        break;
      case 'states':
        obs = this.editingItem
          ? this.geoService.updateState(this.editingItem.id, val as any)
          : this.geoService.createState(this.selectedCountryCode, createVal);
        break;
      case 'towns':
        obs = this.editingItem
          ? this.geoService.updateTown(this.editingItem.id, val as any)
          : this.geoService.createTown(this.selectedStateId, createVal);
        break;
      case 'taluks':
        obs = this.editingItem
          ? this.geoService.updateTaluk(this.editingItem.id, val as any)
          : this.geoService.createTaluk(this.selectedTownId, createVal);
        break;
      case 'villages':
        obs = this.editingItem
          ? this.geoService.updateVillage(this.editingItem.id, val as any)
          : this.geoService.createTalukVillage(this.selectedTalukId, createVal);
        break;
    }

    obs.subscribe({
      next: () => {
        this.messageService.add({ severity: 'success', summary: this.translate.instant('GEOGRAPHY.TOASTS.SAVED_TITLE'), detail: this.translate.instant('GEOGRAPHY.TOASTS.SAVED', { label: this.tabLabel() }) });
        this.showDialog = false;
        this.saving.set(false);
        if (this.activeTab === 'countries') { this.geoService.clearCountriesCache(); this.loadCountries(); }
        else if (this.activeTab === 'states')   this.onCountryChange();
        else if (this.activeTab === 'towns')    this.onStateChange();
        else if (this.activeTab === 'taluks')   this.onTownChange();
        else this.loadVillages();
        this.cdr.detectChanges();
      },
      error: (err: any) => {
        this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message ?? this.translate.instant('GEOGRAPHY.TOASTS.SAVE_FAILED') });
        this.saving.set(false);
        this.cdr.detectChanges();
      },
    });
  }

  pendingStatusToggle: any = null;
  showStatusConfirm = false;
  isTogglingStatus = false;

  toggleItemStatus(item: any) {
    this.pendingStatusToggle = item;
    this.showStatusConfirm = true;
  }

  cancelStatusToggle() {
    this.showStatusConfirm = false;
    this.pendingStatusToggle = null;
  }

  confirmStatusToggle() {
    const item = this.pendingStatusToggle;
    if (!item) return;
    item.isUpdating = true;
    this.isTogglingStatus = true;
    this.cdr.detectChanges();
    // Use the general geography update endpoint for each type
    const endpoint = this.getUpdateEndpoint(item);
    this.http.patch(endpoint, { isActive: !item.isActive })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          item.isActive = !item.isActive;
          item.isUpdating = false;
          this.isTogglingStatus = false;
          this.showStatusConfirm = false;
          this.pendingStatusToggle = null;
          this.messageService.add({ severity: 'success', summary: this.translate.instant('GEOGRAPHY.TOASTS.UPDATED_TITLE'), detail: `${item.name} ${this.translate.instant(item.isActive ? 'GEOGRAPHY.TOASTS.ACTIVATED' : 'GEOGRAPHY.TOASTS.DEACTIVATED')}.` });
          this.applyFilter();
          this.cdr.detectChanges();
        },
        error: (err) => {
          item.isUpdating = false;
          this.isTogglingStatus = false;
          this.showStatusConfirm = false;
          this.pendingStatusToggle = null;
          this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') });
          this.cdr.detectChanges();
        },
      });
  }

  private getUpdateEndpoint(item: any): string {
    switch (this.activeTab) {
      case 'countries': return `/geography/countries/${item.code}`;
      case 'states':    return `/geography/states/${item.id}`;
      case 'towns':     return `/geography/towns/${item.id}`;
      case 'taluks':    return `/geography/taluks/${item.id}`;
      case 'villages':  return `/geography/villages/${item.id}`;
    }
  }

  private getDeleteEndpoint(item: any): string {
    switch (this.activeTab) {
      case 'countries': return `/geography/countries/${item.code}`;
      case 'states':    return `/geography/states/${item.id}`;
      case 'towns':     return `/geography/towns/${item.id}`;
      case 'taluks':    return `/geography/taluks/${item.id}`;
      case 'villages':  return `/geography/villages/${item.id}`;
    }
  }

  confirmDelete(item: any) {
    this.deletingItem = item;
    this.showDeleteModal = true;
    this.cdr.detectChanges();
  }

  executeDelete() {
    if (!this.deletingItem) return;
    this.deleting.set(true);
    this.http.delete(this.getDeleteEndpoint(this.deletingItem))
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('GEOGRAPHY.TOASTS.DELETED_TITLE'), detail: `${this.deletingItem.name} ${this.translate.instant('GEOGRAPHY.TOASTS.DELETED')}` });
          this.showDeleteModal = false;
          this.deletingItem = null;
          this.deleting.set(false);
          // Reload the current list
          if (this.activeTab === 'countries') { this.geoService.clearCountriesCache(); this.loadCountries(); }
          else if (this.activeTab === 'states')   this.onCountryChange();
          else if (this.activeTab === 'towns')    this.onStateChange();
          else if (this.activeTab === 'taluks')   this.onTownChange();
          else this.loadVillages();
          this.cdr.detectChanges();
        },
        error: (err) => {
          this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('GEOGRAPHY.TOASTS.DELETE_FAILED') });
          this.deleting.set(false);
          this.cdr.detectChanges();
        },
      });
  }
}
