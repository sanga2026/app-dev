import {
  Component, Input, Output, EventEmitter, OnInit, OnChanges, OnDestroy, SimpleChanges,
  inject, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { debounceTime, distinctUntilChanged, finalize, takeUntil } from 'rxjs/operators';

/**
 * Searchable "All Banks" filter — replaces a plain <select> that lists every
 * bank, which stops scaling once the platform has more than a couple dozen
 * tenants. Searches `/banks?search=` server-side (same debounced pattern as
 * the bank-scope picker in bank-account-products/bank-number-ranges) instead
 * of requiring every bank to be preloaded into the dropdown.
 */
@Component({
  selector: 'app-bank-filter',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="relative w-full sm:w-64 shrink-0">
      <div class="input-icon-wrap">
        <i class="pi" [class.pi-building-columns]="!!resolvedBank" [class.pi-globe]="!resolvedBank"></i>
        <input type="text"
               [(ngModel)]="bankQuery"
               (ngModelChange)="onQueryChange($event)"
               (focus)="onFocus()"
               (blur)="onBlur()"
               [placeholder]="placeholder"
               autocomplete="off"
               [style.padding-right.rem]="resolvedBank ? 2 : null"
               [class.border-emerald-400]="!!resolvedBank"
               [class.bg-emerald-50]="!!resolvedBank"
               [class.dark:bg-emerald-900\/20]="!!resolvedBank" />
        <i *ngIf="isSearching" class="pi pi-spinner pi-spin text-xs text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"></i>
      </div>

      <button *ngIf="resolvedBank" type="button" (mousedown)="selectAll()"
              class="absolute right-3 top-1/2 -translate-y-1/2 z-10 text-red-400 hover:text-red-600 focus:outline-none">
        <i class="pi pi-times-circle text-sm"></i>
      </button>

      <div *ngIf="showDropdown"
           class="absolute top-full left-0 right-0 mt-1 z-50 bg-white dark:bg-slate-900
                  rounded-xl border border-slate-200 dark:border-slate-700 shadow-xl
                  overflow-y-auto max-h-72">
        <button type="button" (mousedown)="selectAll()"
                class="w-full flex items-center gap-2 px-4 py-2.5 text-left text-sm font-semibold
                       hover:bg-primary-50 dark:hover:bg-primary-900/20
                       border-b border-slate-100 dark:border-slate-800 transition-colors"
                [class.text-primary-600]="!resolvedBank" [class.bg-primary-50]="!resolvedBank"
                [class.dark:bg-primary-900\/20]="!resolvedBank">
          <i class="pi pi-globe text-xs"></i> {{ placeholder }}
          <i *ngIf="!resolvedBank" class="pi pi-check text-xs ml-auto"></i>
        </button>

        <div *ngIf="isSearching && suggestions.length === 0" class="flex items-center gap-2 px-4 py-3 text-sm text-slate-400">
          <i class="pi pi-spinner pi-spin text-xs"></i> Searching...
        </div>

        <button *ngFor="let b of suggestions" type="button" (mousedown)="select(b)"
                class="w-full flex items-center gap-3 px-4 py-2.5 text-left
                       hover:bg-primary-50 dark:hover:bg-primary-900/20
                       border-b border-slate-100 dark:border-slate-800 last:border-0 transition-colors">
          <div class="w-7 h-7 rounded-lg bg-gradient-to-br from-primary-500 to-indigo-600
                      text-white text-[10px] font-bold flex items-center justify-center shrink-0">
            {{ b.name?.slice(0,2)?.toUpperCase() }}
          </div>
          <div class="flex-1 min-w-0">
            <p class="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{{ b.name }}</p>
            <p class="text-[10px] text-slate-400 font-mono">{{ b.ifscPrefix || '—' }}</p>
          </div>
          <i *ngIf="resolvedBank?.id === b.id" class="pi pi-check text-xs text-primary-600"></i>
        </button>

        <div *ngIf="!isSearching && suggestions.length === 0 && bankQuery" class="px-4 py-3 text-sm text-slate-400 text-center">
          No banks found.
        </div>
      </div>
    </div>
  `,
})
export class BankFilterComponent implements OnInit, OnChanges, OnDestroy {
  @Input() selectedBankId: string | null = null;
  @Output() selectedBankIdChange = new EventEmitter<string | null>();
  @Input() placeholder = 'All Banks';

  private http = inject(HttpClient);
  private cdr  = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();
  private search$  = new Subject<string>();

  bankQuery    = '';
  resolvedBank: any = null;
  suggestions: any[] = [];
  isSearching  = false;
  showDropdown = false;

  ngOnInit() {
    this.search$.pipe(debounceTime(300), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe(q => this._search(q));
    if (this.selectedBankId) this._resolve(this.selectedBankId);
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  ngOnChanges(changes: SimpleChanges) {
    if (!changes['selectedBankId'] || changes['selectedBankId'].firstChange) return;
    if (this.selectedBankId && this.resolvedBank?.id !== this.selectedBankId) this._resolve(this.selectedBankId);
    if (!this.selectedBankId) { this.resolvedBank = null; this.bankQuery = ''; }
  }

  onFocus() {
    this.showDropdown = true;
    if (this.suggestions.length === 0 && !this.isSearching) this._search(this.resolvedBank ? '' : this.bankQuery);
  }

  onQueryChange(q: string) {
    if (this.resolvedBank) {
      this.resolvedBank = null;
      this.selectedBankId = null;
      this.selectedBankIdChange.emit(null);
    }
    this.showDropdown = true;
    this.search$.next(q);
  }

  onBlur() {
    setTimeout(() => { this.showDropdown = false; this.cdr.detectChanges(); }, 200);
  }

  private _search(q: string) {
    this.isSearching = true;
    const params = q ? `&search=${encodeURIComponent(q)}` : '';
    this.http.get<any>(`/banks?limit=15&offset=0${params}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSearching = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (r) => { this.suggestions = r.data ?? r ?? []; this.cdr.detectChanges(); } });
  }

  private _resolve(id: string) {
    this.http.get<any>(`/banks/${id}`).pipe(takeUntil(this.destroy$))
      .subscribe({ next: (r) => { this.resolvedBank = r.data ?? r; this.bankQuery = this.resolvedBank?.name ?? ''; this.cdr.detectChanges(); } });
  }

  select(b: any) {
    this.resolvedBank = b;
    this.bankQuery = b.name;
    this.selectedBankId = b.id;
    this.selectedBankIdChange.emit(b.id);
    this.showDropdown = false;
    this.suggestions = [];
  }

  selectAll() {
    this.resolvedBank = null;
    this.bankQuery = '';
    this.selectedBankId = null;
    this.selectedBankIdChange.emit(null);
    this.showDropdown = false;
    this.suggestions = [];
  }
}
