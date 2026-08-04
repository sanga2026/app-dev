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
 * Searchable "All Branches" filter, scoped to a single bank — a branch
 * belongs to exactly one bank, so this always needs a `bankId` to search
 * against. Same debounced search-suggestion pattern as BankFilterComponent;
 * when `bankId` changes (a platform viewer switches which bank they're
 * looking at via BankFilterComponent), any previously-selected branch is
 * cleared since it no longer applies to the new bank.
 */
@Component({
  selector: 'app-branch-filter',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="relative w-full sm:w-56 shrink-0" [class.opacity-50]="!bankId" [class.pointer-events-none]="!bankId">
      <div class="input-icon-wrap">
        <i class="pi" [class.pi-map-marker]="!!resolvedBranch" [class.pi-sitemap]="!resolvedBranch"></i>
        <input type="text"
               [(ngModel)]="branchQuery"
               (ngModelChange)="onQueryChange($event)"
               (focus)="onFocus()"
               (blur)="onBlur()"
               [disabled]="!bankId"
               [placeholder]="bankId ? placeholder : disabledPlaceholder"
               autocomplete="off"
               [style.padding-right.rem]="resolvedBranch ? 2 : null"
               [class.border-emerald-400]="!!resolvedBranch"
               [class.bg-emerald-50]="!!resolvedBranch"
               [class.dark:bg-emerald-900\/20]="!!resolvedBranch" />
        <i *ngIf="isSearching" class="pi pi-spinner pi-spin text-xs text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"></i>
      </div>

      <button *ngIf="resolvedBranch" type="button" (mousedown)="selectAll()"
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
                [class.text-primary-600]="!resolvedBranch" [class.bg-primary-50]="!resolvedBranch"
                [class.dark:bg-primary-900\/20]="!resolvedBranch">
          <i class="pi pi-sitemap text-xs"></i> {{ placeholder }}
          <i *ngIf="!resolvedBranch" class="pi pi-check text-xs ml-auto"></i>
        </button>

        <div *ngIf="isSearching && suggestions.length === 0" class="flex items-center gap-2 px-4 py-3 text-sm text-slate-400">
          <i class="pi pi-spinner pi-spin text-xs"></i> Searching...
        </div>

        <button *ngFor="let b of suggestions" type="button" (mousedown)="select(b)"
                class="w-full flex items-center gap-3 px-4 py-2.5 text-left
                       hover:bg-primary-50 dark:hover:bg-primary-900/20
                       border-b border-slate-100 dark:border-slate-800 last:border-0 transition-colors">
          <div class="w-7 h-7 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600
                      text-white text-[10px] font-bold flex items-center justify-center shrink-0">
            {{ b.name?.slice(0,2)?.toUpperCase() }}
          </div>
          <div class="flex-1 min-w-0">
            <p class="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{{ b.name }}</p>
            <p class="text-[10px] text-slate-400 font-mono">{{ b.ifscCode || b.branchCode || '—' }}</p>
          </div>
          <i *ngIf="resolvedBranch?.id === b.id" class="pi pi-check text-xs text-primary-600"></i>
        </button>

        <div *ngIf="!isSearching && suggestions.length === 0 && branchQuery" class="px-4 py-3 text-sm text-slate-400 text-center">
          No branches found.
        </div>
      </div>
    </div>
  `,
})
export class BranchFilterComponent implements OnInit, OnChanges, OnDestroy {
  @Input() bankId: string | null = null;
  @Input() selectedBranchId: string | null = null;
  @Output() selectedBranchIdChange = new EventEmitter<string | null>();
  @Input() placeholder = 'All Branches';
  @Input() disabledPlaceholder = 'Select a bank first';

  private http = inject(HttpClient);
  private cdr  = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();
  private search$  = new Subject<string>();

  branchQuery    = '';
  resolvedBranch: any = null;
  suggestions: any[] = [];
  isSearching  = false;
  showDropdown = false;

  ngOnInit() {
    this.search$.pipe(debounceTime(300), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe(q => this._search(q));
    if (this.selectedBranchId && this.bankId) this._resolve(this.bankId, this.selectedBranchId);
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['bankId'] && !changes['bankId'].firstChange) {
      // Bank changed out from under us — any previously-selected branch
      // belonged to the old bank and no longer applies.
      this.resolvedBranch = null;
      this.branchQuery = '';
      this.suggestions = [];
      if (this.selectedBranchId) this.selectedBranchIdChange.emit(null);
    }
    if (changes['selectedBranchId'] && !changes['selectedBranchId'].firstChange) {
      if (this.selectedBranchId && this.bankId && this.resolvedBranch?.id !== this.selectedBranchId) {
        this._resolve(this.bankId, this.selectedBranchId);
      }
      if (!this.selectedBranchId) { this.resolvedBranch = null; this.branchQuery = ''; }
    }
  }

  onFocus() {
    if (!this.bankId) return;
    this.showDropdown = true;
    if (this.suggestions.length === 0 && !this.isSearching) this._search(this.resolvedBranch ? '' : this.branchQuery);
  }

  onQueryChange(q: string) {
    if (!this.bankId) return;
    if (this.resolvedBranch) {
      this.resolvedBranch = null;
      this.selectedBranchId = null;
      this.selectedBranchIdChange.emit(null);
    }
    this.showDropdown = true;
    this.search$.next(q);
  }

  onBlur() {
    setTimeout(() => { this.showDropdown = false; this.cdr.detectChanges(); }, 200);
  }

  private _search(q: string) {
    if (!this.bankId) return;
    this.isSearching = true;
    const params = q ? `&search=${encodeURIComponent(q)}` : '';
    this.http.get<any>(`/banks/${this.bankId}/branches?limit=15&offset=0${params}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSearching = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (r) => { this.suggestions = r.data ?? r ?? []; this.cdr.detectChanges(); } });
  }

  private _resolve(bankId: string, id: string) {
    this.http.get<any>(`/banks/${bankId}/branches/${id}`).pipe(takeUntil(this.destroy$))
      .subscribe({ next: (r) => { this.resolvedBranch = r.data ?? r; this.branchQuery = this.resolvedBranch?.name ?? ''; this.cdr.detectChanges(); } });
  }

  select(b: any) {
    this.resolvedBranch = b;
    this.branchQuery = b.name;
    this.selectedBranchId = b.id;
    this.selectedBranchIdChange.emit(b.id);
    this.showDropdown = false;
    this.suggestions = [];
  }

  selectAll() {
    this.resolvedBranch = null;
    this.branchQuery = '';
    this.selectedBranchId = null;
    this.selectedBranchIdChange.emit(null);
    this.showDropdown = false;
    this.suggestions = [];
  }
}
