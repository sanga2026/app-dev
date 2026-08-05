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

  // 🎨 Compute Classes dynamically — mirrors the global .btn-primary/.btn-secondary/
  // .btn-danger/.btn-ghost system (styles.scss) value-for-value, rather than the
  // flatter/rounded-lg look this component used to have on its own. Kept as inline
  // Tailwind utilities (not the global class NAMES) so combining size+variant here
  // never depends on which class happens to win the CSS cascade.
  public get computedClasses(): string {
    const baseClasses = 'inline-flex items-center justify-center gap-2 font-semibold transition-all duration-200 active:scale-95 select-none focus:outline-none focus:ring-2 focus:ring-offset-2 dark:focus:ring-offset-gray-900 disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none';
    const sizeClasses = this.getSizeClasses();
    const variantClasses = this.getVariantClasses();
    const widthClass = this.fullWidth ? 'w-full' : '';

    return `${baseClasses} ${sizeClasses} ${variantClasses} ${widthClass}`;
  }

  private getSizeClasses(): string {
    switch (this.size) {
      case 'sm': return 'px-3 py-1.5 text-xs rounded-xl';
      case 'lg': return 'px-6 py-3.5 text-base rounded-xl';
      case 'md':
      default:   return 'px-4 py-2.5 text-sm rounded-xl';
    }
  }

  private getVariantClasses(): string {
    switch (this.variant) {
      case 'primary':
        return 'text-white bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-700 hover:to-blue-600 shadow-md shadow-blue-500/20 focus:ring-blue-500 hover:-translate-y-px';
      case 'success':
        return 'text-white bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-700 hover:to-emerald-600 shadow-md shadow-emerald-500/20 focus:ring-emerald-500 hover:-translate-y-px';
      case 'danger':
        return 'text-white bg-gradient-to-r from-red-600 to-red-500 hover:from-red-700 hover:to-red-600 shadow-md shadow-red-500/20 focus:ring-red-500 hover:-translate-y-px';
      case 'danger-light':
        return 'text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-900 hover:bg-red-100 dark:hover:bg-red-900/40 focus:ring-red-500';
      case 'secondary':
        return 'text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 focus:ring-slate-400 shadow-sm';
      default:
        return 'text-white bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-700 hover:to-blue-600 focus:ring-blue-500 hover:-translate-y-px';
    }
  }

  public handleClick(event: Event) {
    if (!this.disabled && !this.loading) {
      this.onClick.emit(event);
    }
  }
}