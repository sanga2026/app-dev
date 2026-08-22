import {
  Component, ElementRef, Input, Output, EventEmitter, OnInit, OnChanges, OnDestroy, SimpleChanges,
  ViewChild, inject, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { debounceTime, distinctUntilChanged, finalize, takeUntil } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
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
  /** Overrides the default `/banks/:bankId/branches` search endpoint — the
   * one consumer that needs this is the support-access request form: a
   * platform caller has no standing access to the real branches endpoint
   * (see PLATFORM_RESTRICTED_RESOURCES), so it points here at the minimal
   * {id,name}-only picker endpoint instead
   * (SupportAccessService.listBranchesForRequest). `{bankId}` is replaced
   * with the current `[bankId]` input. */
  @Input() endpointTemplate = '/banks/{bankId}/branches';
  /** Same meaning/default as BankFilterComponent's identical input — true
   * preserves this component's original filter behavior ("All Branches" as
   * a real, resolved default value); set false for a required form field
   * (e.g. the support-access request modal's branch picker), where the
   * field should show a genuinely empty input with a real placeholder
   * until a branch is actually picked, and the "All Branches" row is
   * hidden from the dropdown entirely. */
  @Input() asFilter = true;
  /** Same meaning as BankFilterComponent's identical input — see its own
   * doc comment. */
  @Input() fullWidth = false;

  private http = inject(HttpClient);
  private cdr  = inject(ChangeDetectorRef);
  private globalSettings = inject(GlobalSettingsService);
  private elementRef = inject(ElementRef);
  private translate = inject(TranslateService);
  private destroy$ = new Subject<void>();
  private search$  = new Subject<string>();

  branchQuery    = '';
  resolvedBranch: any = null;
  suggestions: any[] = [];
  isSearching  = false;
  showDropdown = false;

  // "All Branches" is a genuine default value once a bank is scoped — shown
  // as real input text instead of a faded placeholder, same reasoning and
  // pattern as BankFilterComponent's identical fix. Only applies once
  // `bankId` is set; with no bank scoped yet, the field stays genuinely
  // empty/disabled so "Select a bank first" (the real placeholder) shows.
  private userIsTyping = false;

  // Reparented to document.body while open — see BankFilterComponent's
  // identical field comment for the full reasoning (ancestor
  // overflow-hidden clipping + .animate-fade-in-up's lingering transform
  // trapping the panel's z-index inside the wrong stacking context).
  @ViewChild('inputWrap') inputWrap?: ElementRef<HTMLElement>;
  @ViewChild('dropdownPanel', { static: true }) dropdownPanel!: ElementRef<HTMLElement>;
  menuTop = 0;
  menuLeft = 0;
  menuWidth = 0;

  ngOnInit() {
    this.search$.pipe(debounceTime(300), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe(q => this._search(q));
    if (this.selectedBranchId && this.bankId) this._resolve(this.bankId, this.selectedBranchId);
    else this.showAllBranchesDefault();
  }

  /** No-op (leaves branchQuery empty) until a bank is scoped — the
   * disabled-state placeholder ("Select a bank first") should still show. */
  private showAllBranchesDefault() {
    this.branchQuery = this.bankId && this.asFilter ? this.translate.instant(this.placeholder) : '';
    this.userIsTyping = false;
  }
  ngOnDestroy() {
    this.destroy$.next(); this.destroy$.complete();
    this.restorePanel();
  }

  private openDropdown() {
    this.showDropdown = true;
    if (this.inputWrap) {
      const rect = this.inputWrap.nativeElement.getBoundingClientRect();
      this.menuTop = rect.bottom + 4;
      this.menuLeft = rect.left;
      this.menuWidth = rect.width;
    }
    document.body.appendChild(this.dropdownPanel.nativeElement);
  }

  private restorePanel() {
    if (this.dropdownPanel?.nativeElement.parentElement === document.body) {
      this.elementRef.nativeElement.appendChild(this.dropdownPanel.nativeElement);
    }
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['bankId'] && !changes['bankId'].firstChange) {
      // Bank changed out from under us — any previously-selected branch
      // belonged to the old bank and no longer applies.
      this.resolvedBranch = null;
      this.showAllBranchesDefault();
      this.suggestions = [];
      if (this.selectedBranchId) this.selectedBranchIdChange.emit(null);
    }
    if (changes['selectedBranchId'] && !changes['selectedBranchId'].firstChange) {
      if (this.selectedBranchId && this.bankId && this.resolvedBranch?.id !== this.selectedBranchId) {
        this._resolve(this.bankId, this.selectedBranchId);
      }
      if (!this.selectedBranchId) { this.resolvedBranch = null; this.showAllBranchesDefault(); }
    }
  }

  onFocus() {
    if (!this.bankId) return;
    this.openDropdown();
    if (this.suggestions.length === 0 && !this.isSearching) {
      this._search(this.resolvedBranch || !this.userIsTyping ? '' : this.branchQuery);
    }
  }

  onQueryChange(q: string) {
    if (!this.bankId) return;
    this.userIsTyping = true;
    if (this.resolvedBranch) {
      this.resolvedBranch = null;
      this.selectedBranchId = null;
      this.selectedBranchIdChange.emit(null);
    }
    this.openDropdown();
    this.search$.next(q);
  }

  onBlur() {
    setTimeout(() => { this.showDropdown = false; this.restorePanel(); this.cdr.detectChanges(); }, 200);
  }

  private endpointBase(bankId: string): string {
    return this.endpointTemplate.replace('{bankId}', bankId);
  }

  private _search(q: string) {
    if (!this.bankId) return;
    this.isSearching = true;
    const params = q ? `&search=${encodeURIComponent(q)}` : '';
    const limit = this.globalSettings.getSearchSuggestionsLimit();
    this.http.get<any>(`${this.endpointBase(this.bankId)}?limit=${limit}&offset=0${params}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSearching = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (r) => { this.suggestions = r.data ?? r ?? []; this.cdr.detectChanges(); } });
  }

  private _resolve(bankId: string, id: string) {
    // The minimal picker endpoint has no single-record GET — resolve by
    // searching and matching the id client-side instead (the list is
    // small enough this is cheap, and this path only runs once on init
    // when a value is already selected).
    if (this.endpointTemplate !== '/banks/{bankId}/branches') {
      this.http.get<any>(`${this.endpointBase(bankId)}?limit=200&offset=0`).pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (r) => {
            const list = r.data ?? r ?? [];
            this.resolvedBranch = list.find((b: any) => b.id === id) ?? null;
            this.branchQuery = this.resolvedBranch?.name ?? '';
            this.cdr.detectChanges();
          },
        });
      return;
    }
    this.http.get<any>(`/banks/${bankId}/branches/${id}`).pipe(takeUntil(this.destroy$))
      .subscribe({ next: (r) => { this.resolvedBranch = r.data ?? r; this.branchQuery = this.resolvedBranch?.name ?? ''; this.cdr.detectChanges(); } });
  }

  select(b: any) {
    this.resolvedBranch = b;
    this.branchQuery = b.name;
    this.userIsTyping = false;
    this.selectedBranchId = b.id;
    this.selectedBranchIdChange.emit(b.id);
    this.showDropdown = false;
    this.restorePanel();
    this.suggestions = [];
  }

  selectAll() {
    this.resolvedBranch = null;
    this.showAllBranchesDefault();
    this.selectedBranchId = null;
    this.selectedBranchIdChange.emit(null);
    this.showDropdown = false;
    this.restorePanel();
    this.suggestions = [];
  }
}
