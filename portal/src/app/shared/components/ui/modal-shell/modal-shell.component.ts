import { Component, Input, Output, EventEmitter, OnInit, OnDestroy, OnChanges, SimpleChanges, ElementRef, HostListener, inject } from '@angular/core';
import { CommonModule } from '@angular/common';

export type ModalSize = 'sm' | 'md' | 'md-wide' | 'lg' | 'xl' | '2xl';

/** Every hand-rolled modal in the app repeats the same ~8 lines of
 * boilerplate: a fixed inset-0 backdrop that closes on click, a centered
 * card with the border/shadow/rounded/animate-scale-in treatment, and a
 * stopPropagation() on the card so clicking inside it doesn't also close
 * it. This owns exactly that chrome — title, body, and footer are still
 * fully authored by the consumer via content projection, so every modal
 * keeps whatever fields/layout it already has; only the outer wrapper is
 * shared. Title/body/footer are NOT modeled as separate @Inputs, since
 * that would force a rigid shape onto modals as different as a single
 * confirm prompt and a 3-step wizard — <ng-content> stays fully free-form.
 *
 * Teleports itself to <body> on init (same fix confirm-modal.component.ts
 * already uses) — a modal opened from inside a component nested under a
 * PrimeNG dialog or any other stacking-context-creating ancestor (a card
 * with an unrelated transform/filter, a table's sticky header, etc.)
 * otherwise renders BEHIND that ancestor no matter how high its z-index
 * is, since z-index only competes within the same stacking context. */
@Component({
  selector: 'app-modal-shell',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './modal-shell.component.html',
})
export class ModalShellComponent implements OnInit, OnChanges, OnDestroy {
  @Input() visible: boolean = false;
  @Input() size: ModalSize = 'md';
  /** Set false while a save/delete is in flight so an accidental backdrop
   * click or Escape press can't drop unsaved state or abandon a request
   * the user can no longer cancel. */
  @Input() dismissible: boolean = true;
  @Input() closeOnBackdrop: boolean = true;
  @Input() closeOnEscape: boolean = true;
  /** Escape hatch for the rare modal that needs a different width than the
   * size presets give it — appended to, not replacing, the base classes. */
  @Input() contentClass: string = '';

  // ── Structured header/footer (opt-in) ───────────────────────────────────
  // Added so every modal can share one consistent header/scroll/footer
  // shape (fixed header, scrollable body with a visible scrollbar, footer
  // buttons bottom-right) instead of each modal hand-rolling its own —
  // see the app-wide modal design-consistency pass this was built for.
  // Purely additive: a consumer that sets none of these renders EXACTLY as
  // before (no header bar, body keeps its own historical p-6/space-y-4
  // padding, no footer bar) — every existing `<app-modal-shell>` call site
  // across the app needs zero changes to keep working.
  /** Renders the header bar when set — omit for a modal with no dedicated
   * header (rare; prefer setting this). Pass an already-translated string. */
  @Input() headerTitle?: string;
  /** Small line under the title — also already-translated. */
  @Input() headerSubtitle?: string;
  /** PrimeIcons class (e.g. 'pi-user-plus') for the icon badge left of the
   * title. Omitted entirely (no empty badge) if not set. */
  @Input() headerIcon?: string;
  /** 'danger' recolors the icon badge red — for a destructive-action
   * confirm prompt where the icon itself needs to read as a warning, not
   * just a neutral affordance. */
  @Input() headerIconTone: 'primary' | 'danger' = 'primary';
  /** Renders the footer bar and its `[modal-footer]`-projected content when
   * true. Off by default so an unmigrated consumer whose whole content
   * (including its own hand-rolled footer) flows into the default body
   * slot doesn't also get an empty bordered bar underneath it. */
  @Input() showFooter = false;

  @Output() visibleChange = new EventEmitter<boolean>();
  /** Fires only on a genuine user-initiated dismiss (backdrop/Escape/close
   * button) — never on a parent setting [visible]="false" itself, so a
   * consumer can safely run cleanup here without it double-firing. */
  @Output() dismissed = new EventEmitter<void>();

  private el = inject(ElementRef);
  private wasVisible = false;

  ngOnInit() {
    document.body.appendChild(this.el.nativeElement);
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['visible']) this.wasVisible = changes['visible'].previousValue ?? false;
  }

  ngOnDestroy() {
    if (this.el.nativeElement?.parentNode) {
      this.el.nativeElement.parentNode.removeChild(this.el.nativeElement);
    }
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    if (this.visible && this.closeOnEscape) this.close();
  }

  onBackdropClick() {
    if (this.closeOnBackdrop) this.close();
  }

  close() {
    if (!this.dismissible) return;
    this.visible = false;
    this.visibleChange.emit(false);
    this.dismissed.emit();
  }

  /**
   * The preset widths.
   *
   * Note the names are one step ahead of Tailwind's — 'lg' is max-w-2xl —
   * which leaves a wide gap between 'md' (448px) and 'lg' (672px). 'md-wide'
   * fills it, for a modal that needs more room than a confirmation but is not
   * a full form: the customer search sat at 'md' and read noticeably narrower
   * than the transaction dialogs it opens beside. Added rather than widening
   * 'lg', which 40-odd modals already depend on.
   *
   * 580px exactly, not Tailwind's nearest step (max-w-xl, 576px): the
   * transaction dialogs are a hand-set 580px, and 4px out still reads as two
   * different components sitting side by side.
   */
  get sizeClass(): string {
    switch (this.size) {
      case 'sm': return 'max-w-sm';
      case 'md-wide': return 'max-w-[580px]';
      case 'lg': return 'max-w-2xl';
      case 'xl': return 'max-w-4xl';
      case '2xl': return 'max-w-6xl';
      case 'md':
      default:   return 'max-w-md';
    }
  }
}
