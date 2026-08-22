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
 * Searchable "All Banks" filter — replaces a plain <select> that lists every
 * bank, which stops scaling once the platform has more than a couple dozen
 * tenants. Searches `/banks?search=` server-side (same debounced pattern as
 * the bank-scope picker in bank-account-products/bank-number-ranges) instead
 * of requiring every bank to be preloaded into the dropdown.
 */
@Component({
  selector: 'app-bank-filter',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './bank-filter.component.html',
})
export class BankFilterComponent implements OnInit, OnChanges, OnDestroy {
  @Input() selectedBankId: string | null = null;
  @Output() selectedBankIdChange = new EventEmitter<string | null>();
  /** An i18n key by default — pass a literal string to override with already-resolved text. */
  @Input() placeholder = 'BANK_FILTER.ALL_BANKS';
  /** true (default) preserves every existing call site's behavior — this
   * component started life as a list FILTER, where "All Banks" is itself a
   * genuine, resolved, always-valid selection (shown as real dark input
   * text, not a faded placeholder — see the `userIsTyping` field comment).
   * Set false when this is used as a REQUIRED form field instead (e.g. a
   * "who is this request for" picker) — there, no-selection isn't a valid
   * value the way "All Banks" is, so the field should render a genuinely
   * empty input with a real (lighter) HTML placeholder until something is
   * actually picked, and the dropdown's "select all" row (which has no
   * meaning outside filtering) is hidden. */
  @Input() asFilter = true;
  /** false (default) keeps the original filter-toolbar width cap
   * (`sm:w-64`) — fine for a compact filter row, but leaves dead space
   * when this is dropped into a wide form-field grid cell instead (e.g.
   * user-onboard-modal's 2-column scope section). Set true there so it
   * fills the cell like every other field in the grid. */
  @Input() fullWidth = false;

  private http = inject(HttpClient);
  private cdr  = inject(ChangeDetectorRef);
  private globalSettings = inject(GlobalSettingsService);
  private elementRef = inject(ElementRef);
  private translate = inject(TranslateService);
  private destroy$ = new Subject<void>();
  private search$  = new Subject<string>();

  bankQuery    = '';
  resolvedBank: any = null;
  suggestions: any[] = [];
  isSearching  = false;
  showDropdown = false;

  // "All Banks" is a genuine default VALUE, not an empty/unset field — shown
  // as real input text (dark, confident) instead of a faded HTML
  // placeholder, matching how SearchSelectComponent-based filters (Status,
  // Priority, etc.) already treat their own "All X" option as resolved from
  // the start. `userIsTyping` tracks whether the current bankQuery text is
  // this default label (still safe to search with '' on focus, same as a
  // real resolved bank) or something the user has actually typed.
  private userIsTyping = false;

  // The suggestion panel is reparented to document.body while open, and its
  // position computed from the input's live rect — see the .html/toggle
  // comments and ReportDownloadMenuComponent (same pattern, same reason):
  // `position: absolute` here gets silently clipped by any ancestor
  // `overflow-hidden` card, or its z-index gets trapped inside an ancestor's
  // own stacking context if that ancestor has a lingering CSS `transform`
  // (this app's `.animate-fade-in-up` entrance animation leaves one via
  // `animation-fill-mode: both`) — both are extremely common wrapping
  // contexts for this filter (used inside `.card` filter rows everywhere).
  @ViewChild('inputWrap') inputWrap?: ElementRef<HTMLElement>;
  @ViewChild('dropdownPanel', { static: true }) dropdownPanel!: ElementRef<HTMLElement>;
  menuTop = 0;
  menuLeft = 0;
  menuWidth = 0;

  ngOnInit() {
    this.search$.pipe(debounceTime(300), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe(q => this._search(q));
    if (this.selectedBankId) this._resolve(this.selectedBankId);
    else this.showAllBanksDefault();
  }

  private showAllBanksDefault() {
    this.bankQuery = this.asFilter ? this.translate.instant(this.placeholder) : '';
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
    if (!changes['selectedBankId'] || changes['selectedBankId'].firstChange) return;
    if (this.selectedBankId && this.resolvedBank?.id !== this.selectedBankId) this._resolve(this.selectedBankId);
    if (!this.selectedBankId) { this.resolvedBank = null; this.showAllBanksDefault(); }
  }

  onFocus() {
    this.openDropdown();
    if (this.suggestions.length === 0 && !this.isSearching) {
      this._search(this.resolvedBank || !this.userIsTyping ? '' : this.bankQuery);
    }
  }

  onQueryChange(q: string) {
    this.userIsTyping = true;
    if (this.resolvedBank) {
      this.resolvedBank = null;
      this.selectedBankId = null;
      this.selectedBankIdChange.emit(null);
    }
    this.openDropdown();
    this.search$.next(q);
  }

  onBlur() {
    setTimeout(() => { this.showDropdown = false; this.restorePanel(); this.cdr.detectChanges(); }, 200);
  }

  private _search(q: string) {
    this.isSearching = true;
    const params = q ? `&search=${encodeURIComponent(q)}` : '';
    const limit = this.globalSettings.getSearchSuggestionsLimit();
    this.http.get<any>(`/banks?limit=${limit}&offset=0${params}`)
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
    this.userIsTyping = false;
    this.selectedBankId = b.id;
    this.selectedBankIdChange.emit(b.id);
    this.showDropdown = false;
    this.restorePanel();
    this.suggestions = [];
  }

  selectAll() {
    this.resolvedBank = null;
    this.showAllBanksDefault();
    this.selectedBankId = null;
    this.selectedBankIdChange.emit(null);
    this.showDropdown = false;
    this.restorePanel();
    this.suggestions = [];
  }
}
