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
  templateUrl: './bank-filter.component.html',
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
