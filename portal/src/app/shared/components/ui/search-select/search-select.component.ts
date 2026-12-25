import {
  Component, Input, forwardRef, inject, ChangeDetectorRef, ChangeDetectionStrategy, OnChanges, SimpleChanges,
  AfterViewInit, OnDestroy, ElementRef, ViewChild, HostListener,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  FormsModule, ControlValueAccessor, NG_VALUE_ACCESSOR, NG_VALIDATORS, Validator, AbstractControl, ValidationErrors,
} from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

export interface SearchSelectOption {
  value: string;
  label: string;
  sublabel?: string;
  /**
   * Extra text this option should also match on — a ledger head's Kannada
   * name, an account's holder, a code spelled another way. Never displayed;
   * purely to make the thing findable by what the reader actually knows.
   * Optional, so every existing caller behaves exactly as it did.
   */
  searchText?: string;
  /**
   * Renders this entry as a non-selectable section heading rather than a
   * choice — for a list that is really two lists, like "the types this
   * society runs" followed by "everything else". Optional: an option without
   * it behaves exactly as it always did.
   */
  heading?: boolean;
}

/**
 * Search-with-suggestions input used app-wide as the single dropdown
 * control — platform-managed data (Currencies, Reference Data values,
 * Document Types, Geography) AND fixed TypeScript enums alike. The app
 * deliberately has no native `<select>` left anywhere in a modal or detail
 * page; this is the one dropdown UX everywhere, so it's never ambiguous to
 * a user which kind of field they're looking at.
 *
 * Modeled on BankFilterComponent/BranchFilterComponent's proven
 * resolved-state/clear-button UX, generalized into a reusable
 * ControlValueAccessor so it drops into `formControlName` like any other
 * input. Filters `[options]` client-side (every consumer so far — Currency,
 * Reference Data, Document Types — already fetches its full, cached list up
 * front; there's nothing to debounce against the server for these small,
 * platform-config-sized lists). A field bound to this control is genuinely
 * required to hold a real option's `value` — typing free text that doesn't
 * resolve to one clears the bound value and fails validation (`noMatch`)
 * until a real suggestion is picked, exactly like BankFilterComponent
 * already does for `selectedBankId`, but now enforced as a form error
 * instead of just silently unsetting.
 */
@Component({
  selector: 'app-search-select',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './search-select.component.html',
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => SearchSelectComponent), multi: true },
    { provide: NG_VALIDATORS, useExisting: forwardRef(() => SearchSelectComponent), multi: true },
  ],
})
export class SearchSelectComponent implements ControlValueAccessor, Validator, OnChanges, AfterViewInit, OnDestroy {
  @Input() options: SearchSelectOption[] = [];
  /** i18n key by default — pass an already-resolved literal to override. */
  @Input() placeholder = 'COMMON.SEARCH_SELECT.PLACEHOLDER';
  /** Optional icon shown in place of the tick, e.g. 'pi-flag' for a status filter. */
  @Input() leadIcon: string | null = null;
  /** What the box filters ("Status"), shown on hover over that icon and read by screen readers. */
  @Input() fieldName: string | null = null;
  @Input() emptyDataText = 'COMMON.SEARCH_SELECT.NO_DATA';
  @Input() noResultsText = 'COMMON.SEARCH_SELECT.NO_RESULTS';
  @Input() loading = false;
  /** When the list has exactly one real choice and nothing is chosen yet,
   * choose it — a country, state, taluk, time zone or any other list that
   * only holds one entry should not make staff click it. Opt out with
   * [autoPickSingle]="false" where leaving it empty means something. */
  @Input() autoPickSingle = true;

  /** How many choices the open list shows before the person types; the rest
   * are found by typing (the list says how many more there are). */
  @Input() maxSuggestions = 20;

  readonly cdr = inject(ChangeDetectorRef);
  private readonly el = inject(ElementRef<HTMLElement>);

  /** The suggestion panel — teleported to <body> in ngAfterViewInit() and
   * positioned with `fixed` coordinates computed off the input's own
   * bounding box (updateDropdownPosition()). Without this, the panel (a
   * plain CSS `position:absolute` descendant) gets trapped inside whatever
   * ancestor happens to establish a CSS stacking context — most commonly
   * the filter row's own `.card.animate-fade-in-up` wrapper, since an
   * `animation`/`transform`/`opacity` property creates one even with no
   * explicit z-index — so a later sibling section (the results table, a
   * card with no special stacking of its own) paints OVER it regardless of
   * how high the panel's own z-index is set. Same root cause and same fix
   * ModalShellComponent/ConfirmModalComponent already use for this exact
   * class of bug. */
  @ViewChild('dropdownPanel') private dropdownPanelRef?: ElementRef<HTMLElement>;
  @ViewChild('inputEl') private inputElRef?: ElementRef<HTMLInputElement>;

  query = '';
  value: string | null = null;
  suggestions: SearchSelectOption[] = [];
  showDropdown = false;
  /** Settable two ways: a plain `[disabled]` binding (template-driven forms,
   * which have no setDisabledState() hook) and reactive forms' own
   * disable()/enable() via the CVA method below — both just assign this
   * same field, so either can drive it interchangeably. */
  @Input() disabled = false;

  dropdownTop = 0;
  dropdownLeft = 0;
  dropdownWidth = 0;

  private onChange: (v: string | null) => void = () => {};
  private onTouchedFn: () => void = () => {};

  ngOnChanges(changes: SimpleChanges) {
    // Options can legitimately arrive AFTER a value was already written (a
    // form patched with an existing record's code while the platform list
    // is still loading) — once they land, re-resolve the display text from
    // the bare code/id we had to fall back to.
    if (changes['options'] && this.value) this.resolveQueryFromValue();
    if (changes['options'] || changes['loading']) this.pickOnlyOption();
  }

  private pickOnlyOption() {
    if (!this.autoPickSingle || this.disabled || this.loading || this.value) return;
    const real = this.options.filter((o) => !o.heading);
    if (real.length !== 1) return;
    const only = real[0];
    // An empty value is the "All" / "Any" choice of a filter, not a real
    // record. Picking it changes nothing on screen but still fires the
    // parent's change handler, and a parent that rebuilds its option list on
    // every check would then pick it again forever (this froze the System
    // Messages page while its categories were loading).
    if (only.value === '' || only.value == null) return;
    // After this change-detection pass: a parent reacting to valueChanges must
    // not update its own bindings mid-check.
    Promise.resolve().then(() => {
      if (this.value || this.disabled) return;
      if (this.options.filter((o) => !o.heading).length !== 1) return;
      this.value = only.value;
      this.query = only.label;
      this.onChange(this.value);
      this.cdr.markForCheck();
    });
  }

  ngAfterViewInit() {
    if (this.dropdownPanelRef) document.body.appendChild(this.dropdownPanelRef.nativeElement);
  }

  ngOnDestroy() {
    const node = this.dropdownPanelRef?.nativeElement;
    if (node?.parentNode) node.parentNode.removeChild(node);
  }

  /** Recomputed on open and on every window scroll/resize while open — a
   * `fixed`-position panel doesn't move with the page on its own, so a
   * scroll while the dropdown is open would otherwise leave it visually
   * detached from the input it belongs to. */
  private updateDropdownPosition() {
    const input = this.inputElRef?.nativeElement;
    if (!input) return;
    const rect = input.getBoundingClientRect();
    this.dropdownTop = rect.bottom + 4;
    this.dropdownLeft = rect.left;
    this.dropdownWidth = rect.width;
  }

  @HostListener('window:scroll')
  @HostListener('window:resize')
  onWindowScrollOrResize() {
    if (this.showDropdown) this.updateDropdownPosition();
  }

  get resolvedOption(): SearchSelectOption | null {
    // Never a heading. A heading carries no meaningful value, so one with an
    // empty value matched the nothing-is-chosen state and displayed itself as
    // the current selection — which is how "Not offered here yet" turned up
    // in the box as though somebody had picked it.
    return this.options.find((o) => !o.heading && o.value === this.value) ?? null;
  }

  /** OnPush + ControlValueAccessor gotcha: writeValue() is an imperative
   * call from the forms machinery (NgModel/FormControlDirective), not an
   * `@Input` change — OnPush only re-renders automatically on an `@Input`
   * diff, an event originating from within this component, or an explicit
   * markForCheck(). Every OTHER consumer of this component happens to work
   * without this because its value gets set either by a real user click on
   * ITS OWN dropdown (select() below, an event that already originates from
   * this component) or via formControlName patched from a parent's own
   * template re-render. But a PARENT component setting the bound value
   * programmatically via plain `[(ngModel)]` (e.g.
   * TenureOrDateInputComponent seeding its unit picker in ngOnInit(), or
   * re-deriving it when the selected product's tenure unit changes) updates
   * `this.query`/`this.value` here with nothing to trigger a re-check —
   * the input keeps showing its placeholder even though a real value is
   * set underneath. markForCheck() closes that gap for every caller. */
  writeValue(val: string | null): void {
    this.value = val;
    this.resolveQueryFromValue();
    this.cdr.markForCheck();
  }
  registerOnChange(fn: (v: string | null) => void): void { this.onChange = fn; }
  registerOnTouched(fn: () => void): void { this.onTouchedFn = fn; }
  setDisabledState(isDisabled: boolean): void {
    this.disabled = isDisabled;
    if (!isDisabled) this.pickOnlyOption();
  }

  private resolveQueryFromValue() {
    const opt = this.options.find((o) => o.value === this.value);
    this.query = opt ? opt.label : (this.value ?? '');
  }

  /** Free text that doesn't resolve to a real option (and isn't just
   * empty/untouched) is invalid — the bound value can only ever be a real
   * option's `value`, never arbitrary typed text. Carries the typed text
   * itself so the error message can quote it back
   * (VALIDATION.FIELD_NO_MATCH — see getFieldErrorMessage()).
   *
   * Checks `this.value == null`, NOT `!this.value` — an option can
   * legitimately resolve to a falsy value (e.g. a "None" sentinel option
   * with `value: ''`, used by processingFeeType/shareCreditType and
   * others). `!this.value` treated that resolved `''` the same as an
   * unresolved value, so selecting "None" permanently marked the control
   * invalid even though onQueryChange()/writeValue() never use `''` as the
   * "nothing resolved yet" sentinel — that's always `null`. This silently
   * broke scrollToFirstInvalidField() for any form with such a field
   * earlier in the DOM than the actual invalid one: querySelector's
   * `.ng-invalid[formcontrolname]` match stopped at the falsely-invalid
   * "None" field instead of reaching the real problem further down. */
  validate(_control: AbstractControl): ValidationErrors | null {
    return this.query && this.value == null ? { noMatch: { value: this.query } } : null;
  }

  onFocus() {
    if (this.disabled) return;
    this.showDropdown = true;
    this.updateDropdownPosition();
    this.filterSuggestions();
  }

  onQueryChange(q: string) {
    this.query = q;
    if (this.value) { this.value = null; this.onChange(null); }
    this.showDropdown = true;
    this.updateDropdownPosition();
    this.filterSuggestions();
  }

  onBlur() {
    this.onTouchedFn();
    // Delay so a suggestion button's (mousedown) still registers before the
    // dropdown unmounts — mousedown fires before blur's focus loss resolves.
    setTimeout(() => { this.showDropdown = false; this.cdr.detectChanges(); }, 200);
  }

  /**
   * Best match first.
   *
   * A chart of accounts is the case that forced this: typing a head's number
   * matched every longer number containing those digits just as strongly, so
   * "13" could bury Fixed Deposit under Printing & Stationery (113). Rank by
   * how the match was made — the whole label, then the leading word, which
   * for a ledger head is its code — and the thing you named comes first.
   */
  private rank(option: SearchSelectOption, q: string): number {
    const label = option.label.toLowerCase();
    const lead = label.split(/[\s·]+/)[0] ?? '';
    if (lead === q) return 0;                       // the code, exactly
    if (label === q) return 1;                      // the whole label
    if (lead.startsWith(q)) return 2;               // the code, begun
    if (label.startsWith(q)) return 3;              // the label, begun
    if (label.includes(q)) return 4;                // somewhere in the label
    return 5;                                       // only in the hidden text
  }

  /** How many rows the dropdown will show. Beyond this it says how many
   *  more matched rather than silently truncating. */
  /** How many matched in total, so the list can admit it is not showing all. */
  public matchCount = 0;

  private filterSuggestions() {
    const q = this.query.trim().toLowerCase();
    if (!q) {
      // Headings are furniture: they label the sections but are not choices,
      // so they must not inflate the "N more" tally either.
      this.matchCount = this.options.filter((o) => !o.heading).length;
      this.suggestions = this.options.slice(0, this.maxSuggestions);
      return;
    }
    const hits = this.options.filter((o) => !o.heading && (
      o.label.toLowerCase().includes(q)
      || o.value.toLowerCase().includes(q)
      || (o.searchText ?? '').toLowerCase().includes(q)));
    // Stable within a rank, so an equally-good match keeps the caller's order.
    const ranked = hits
      .map((o, i) => ({ o, r: this.rank(o, q), i }))
      .sort((a, b) => (a.r - b.r) || (a.i - b.i))
      .map((x) => x.o);
    this.matchCount = ranked.length;
    this.suggestions = ranked.slice(0, this.maxSuggestions);
  }

  select(opt: SearchSelectOption) {
    // A heading is furniture, not a choice. Clicking it must do nothing at
    // all — including not closing the dropdown, which would read as the
    // click having been accepted.
    if (opt.heading) return;
    this.value = opt.value;
    this.query = opt.label;
    this.onChange(this.value);
    this.onTouchedFn();
    this.showDropdown = false;
    this.suggestions = [];
  }

  clear(event: Event) {
    // Mirrors onFocus()'s identical guard — the button itself is now hidden
    // while disabled (see the template's *ngIf), but this stays as
    // defense-in-depth against any other invocation path (e.g. a stale
    // event queued right as the field disables mid-click).
    if (this.disabled) return;
    event.preventDefault();
    this.value = null;
    this.query = '';
    this.onChange(null);
    this.onTouchedFn();
    // Reopen with every option on offer immediately — clearing a value
    // almost always means "I want to pick a different one", so drop
    // straight into that instead of making the user click back into the
    // input first. preventDefault() above already stopped the input from
    // losing focus when the clear button was pressed.
    this.showDropdown = true;
    this.updateDropdownPosition();
    this.filterSuggestions();
    this.cdr.detectChanges();
  }
}
