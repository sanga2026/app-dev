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
  @Input() emptyDataText = 'COMMON.SEARCH_SELECT.NO_DATA';
  @Input() noResultsText = 'COMMON.SEARCH_SELECT.NO_RESULTS';
  @Input() loading = false;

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
    return this.options.find((o) => o.value === this.value) ?? null;
  }

  writeValue(val: string | null): void {
    this.value = val;
    this.resolveQueryFromValue();
  }
  registerOnChange(fn: (v: string | null) => void): void { this.onChange = fn; }
  registerOnTouched(fn: () => void): void { this.onTouchedFn = fn; }
  setDisabledState(isDisabled: boolean): void { this.disabled = isDisabled; }

  private resolveQueryFromValue() {
    const opt = this.options.find((o) => o.value === this.value);
    this.query = opt ? opt.label : (this.value ?? '');
  }

  /** Free text that doesn't resolve to a real option (and isn't just
   * empty/untouched) is invalid — the bound value can only ever be a real
   * option's `value`, never arbitrary typed text. Carries the typed text
   * itself so the error message can quote it back
   * (VALIDATION.FIELD_NO_MATCH — see getFieldErrorMessage()). */
  validate(_control: AbstractControl): ValidationErrors | null {
    return this.query && !this.value ? { noMatch: { value: this.query } } : null;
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

  private filterSuggestions() {
    const q = this.query.trim().toLowerCase();
    this.suggestions = !q
      ? this.options.slice(0, 20)
      : this.options
          .filter((o) => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q))
          .slice(0, 20);
  }

  select(opt: SearchSelectOption) {
    this.value = opt.value;
    this.query = opt.label;
    this.onChange(this.value);
    this.onTouchedFn();
    this.showDropdown = false;
    this.suggestions = [];
  }

  clear(event: Event) {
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
