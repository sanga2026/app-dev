import {
  Component, Input, Output, EventEmitter, OnInit, OnChanges, OnDestroy, SimpleChanges,
  inject, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { debounceTime, distinctUntilChanged, finalize, takeUntil } from 'rxjs/operators';
import { TranslateModule } from '@ngx-translate/core';
import { GlobalSettingsService } from '../../../../core/services/global-settings.service';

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
  imports: [CommonModule, FormsModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './branch-filter.component.html',
})
export class BranchFilterComponent implements OnInit, OnChanges, OnDestroy {
  @Input() bankId: string | null = null;
  @Input() selectedBranchId: string | null = null;
  @Output() selectedBranchIdChange = new EventEmitter<string | null>();
  /** i18n keys by default — pass a literal string to override with already-resolved text. */
  @Input() placeholder = 'BRANCH_FILTER.ALL_BRANCHES';
  @Input() disabledPlaceholder = 'BRANCH_FILTER.SELECT_BANK_FIRST';

  private http = inject(HttpClient);
  private cdr  = inject(ChangeDetectorRef);
  private globalSettings = inject(GlobalSettingsService);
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
    const limit = this.globalSettings.getSearchSuggestionsLimit();
    this.http.get<any>(`/banks/${this.bankId}/branches?limit=${limit}&offset=0${params}`)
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
