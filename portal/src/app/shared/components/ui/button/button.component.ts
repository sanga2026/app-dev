import { Component, Input, Output, EventEmitter, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';

export type ButtonVariant = 'primary' | 'secondary' | 'success' | 'success-light' | 'danger' | 'danger-light' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';
export type ButtonAnimation = 'default' | 'none' | 'pulse';
export type ButtonFontWeight = 'medium' | 'semibold' | 'bold';

/** App-wide button — every "raw `<button class="btn-...">`" in the portal
 * should become this instead, so a size/color/animation change to the
 * button system happens once here rather than being hand-copied across
 * ~90 files. Renders as an `<a>` (with the same visual classes) instead of
 * a `<button>` when [routerLink] is set, since a lot of what LOOK like
 * buttons in this app ("View Account", "Manage Users") are actually
 * navigation, not an action handler — giving them real link semantics
 * (open in new tab, hover preview, crawlable) instead of a click handler
 * that calls router.navigate(). */
@Component({
  selector: 'app-button',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './button.component.html',
  // display:contents removes the <app-button> host itself from the render
  // tree (keeping only its rendered <button>/<a> child as a real box) —
  // without this, an unstyled custom element defaults to `display:inline`,
  // which (a) gets "blockified" by a flex/grid parent per spec but with no
  // flex-grow/basis of its own, so [fullWidth]="true" (which only ever set
  // `w-full` on the INNER tag, never the host) had no real containing
  // block to size 100% against — two [fullWidth] buttons side by side in a
  // `flex gap-3` footer (this app's standard modal-footer pattern, used in
  // ~15+ modals) shrank to their own content width instead of splitting
  // the row evenly, leaving them stranded on the left with dead space on
  // the right. With the host transparent, the inner tag becomes the real
  // flex item and `width:100%` correctly resolves against the actual
  // footer row.
  styles: [':host { display: contents; }'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ButtonComponent {
  // Configuration
  @Input() label: string = '';
  @Input() icon?: string;
  @Input() iconPos: 'left' | 'right' = 'left';
  @Input() variant: ButtonVariant = 'primary';
  @Input() size: ButtonSize = 'md';
  @Input() type: 'button' | 'submit' | 'reset' = 'button';

  /** Renders as an icon-only square button (`.btn-icon`) — the [label] is
   * still required and rendered for screen readers via [ariaLabel]
   * (falls back to [label] itself if ariaLabel isn't set), just visually
   * hidden instead of shown next to the icon. */
  @Input() iconOnly: boolean = false;
  @Input() ariaLabel?: string;

  /** Visual-only escape hatch for the rare one-off tweak that doesn't
   * justify a whole new variant (e.g. a slightly different border radius
   * on one page) — most call sites should never need this; reach for
   * [variant]/[tone] first. */
  @Input() customClass: string = '';

  /** Overrides the base .btn's font-semibold — most buttons should leave
   * this at the default; a lighter/heavier weight is occasionally useful
   * for a big glanceable CTA vs. a dense toolbar of secondary actions. */
  @Input() fontWeight?: ButtonFontWeight;

  /** 'default' = the button system's normal hover-lift + active:scale-95
   * micro-interaction. 'none' strips it (e.g. a button embedded somewhere
   * a transform would visually clip/clash). 'pulse' adds a soft ambient
   * pulse ring, reserved for the one primary CTA on a page that genuinely
   * needs to draw the eye (don't use on more than one button per screen —
   * it stops meaning anything if everything pulses). */
  @Input() animation: ButtonAnimation = 'default';

  // Navigation — set this INSTEAD OF handling (onClick) to navigate; see
  // the class doc comment for why a link-shaped action gets real <a>
  // semantics rather than a programmatic navigate() in a click handler.
  @Input() routerLink?: string | any[];
  @Input() queryParams?: Record<string, any>;

  // States
  @Input() disabled: boolean = false;
  @Input() loading: boolean = false;
  @Input() fullWidth: boolean = false;

  // Events — ignored while [routerLink] is set (the <a> tag navigates on
  // its own); still fires for a routerLink button's disabled/loading guard
  // via handleClick's own check, same as the plain-button path.
  @Output() onClick = new EventEmitter<Event>();

  /** Applies the actual global .btn-* class NAMES (styles.scss) instead of
   * re-declaring the same Tailwind utilities a second time — a color/
   * shadow/spacing change to the shared system applies everywhere this
   * component is used without touching this file. Size/variant/icon-only/
   * animation classes are all non-overlapping (each governs a different
   * CSS concern), so combining them is safe regardless of cascade order. */
  public get computedClasses(): string {
    const parts = [
      this.getVariantClass(),
      this.getSizeClass(),
      this.iconOnly ? 'btn-icon' : '',
      this.fullWidth ? 'w-full' : '',
      this.fontWeight ? `!font-${this.fontWeight}` : '',
      this.animation === 'none' ? 'btn-anim-none' : this.animation === 'pulse' ? 'btn-anim-pulse' : '',
      this.customClass,
    ];
    return parts.filter(Boolean).join(' ');
  }

  public get computedAriaLabel(): string {
    return this.ariaLabel || this.label;
  }

  // 'md' (the default when [size] isn't set) intentionally renders at the
  // same height as 'sm' — the app standardized on one button height
  // everywhere except the rare deliberate [size]="'lg'" call site (e.g. the
  // login page's single Sign In CTA). Before this, an un-sized <app-button>
  // silently fell through to the base .btn class's taller padding, which is
  // how ~135 buttons across the app ended up inconsistent with their
  // explicitly-sm siblings without anyone choosing that on purpose.
  private getSizeClass(): string {
    switch (this.size) {
      case 'lg': return 'btn-lg';
      case 'sm':
      case 'md':
      default:   return 'btn-sm';
    }
  }

  private getVariantClass(): string {
    switch (this.variant) {
      case 'primary':       return 'btn-primary';
      case 'success':       return 'btn-success';
      case 'success-light': return 'btn-success-light';
      case 'danger':        return 'btn-danger';
      case 'danger-light':  return 'btn-danger-light';
      case 'ghost':         return 'btn-ghost';
      case 'secondary':     return 'btn-secondary';
      default:              return 'btn-primary';
    }
  }

  public handleClick(event: Event) {
    if (!this.disabled && !this.loading) {
      this.onClick.emit(event);
    } else {
      event.preventDefault();
      event.stopPropagation();
    }
  }
}
