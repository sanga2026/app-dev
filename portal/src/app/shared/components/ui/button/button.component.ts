import { Component, Input, Output, EventEmitter, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';

export type ButtonVariant = 'primary' | 'secondary' | 'success' | 'danger' | 'danger-light';
export type ButtonSize = 'sm' | 'md' | 'lg';

@Component({
  selector: 'app-button',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './button.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ButtonComponent {
  // 🎛️ Configurations
  @Input() label: string = '';
  @Input() icon?: string;
  @Input() iconPos: 'left' | 'right' = 'left';
  @Input() variant: ButtonVariant = 'primary';
  @Input() size: ButtonSize = 'md';
  @Input() type: 'button' | 'submit' | 'reset' = 'button';
  
  // 🚦 States
  @Input() disabled: boolean = false;
  @Input() loading: boolean = false;
  @Input() fullWidth: boolean = false;

  // 📡 Events
  @Output() onClick = new EventEmitter<Event>();

  // Applies the actual global .btn-* class NAMES (styles.scss) instead of
  // re-declaring the same Tailwind utilities a second time — this used to
  // hardcode a value-for-value copy of the .btn-primary/.btn-danger/etc
  // rules, which meant a color/shadow/spacing change to the shared system
  // silently stopped applying here until someone remembered to update both
  // places. Size and variant classes are non-overlapping (variant sets
  // color/shadow, size sets padding/text-size), so combining e.g.
  // "btn-primary btn-sm" is safe regardless of which rule the cascade
  // resolves first.
  public get computedClasses(): string {
    const variantClass = this.getVariantClass();
    const sizeClass = this.getSizeClass();
    const widthClass = this.fullWidth ? 'w-full' : '';

    return `${variantClass} ${sizeClass} ${widthClass}`.trim();
  }

  private getSizeClass(): string {
    switch (this.size) {
      case 'sm': return 'btn-sm';
      case 'lg': return 'btn-lg';
      case 'md':
      default:   return '';
    }
  }

  private getVariantClass(): string {
    switch (this.variant) {
      case 'primary':     return 'btn-primary';
      case 'success':     return 'btn-success';
      case 'danger':      return 'btn-danger';
      case 'danger-light': return 'btn-danger-light';
      case 'secondary':   return 'btn-secondary';
      default:            return 'btn-primary';
    }
  }

  public handleClick(event: Event) {
    if (!this.disabled && !this.loading) {
      this.onClick.emit(event);
    }
  }
}