import { Directive, ElementRef, HostListener, Input, inject } from '@angular/core';

/**
 * Restricts a text/tel input to digit characters only — blocks the keystroke,
 * paste, and drop before it ever reaches the DOM value, rather than validating
 * after the fact. Country-code/symbol prefixes (e.g. "+91") are usually handled
 * by a separate dropdown wherever this is used, so the field itself only ever
 * needs 0-9 — except a few E.164-format fields (e.g. bank hqPhone) that store
 * the '+' inline; pass [appDigitsOnly]="{ allowLeadingPlus: true }" for those,
 * which permits a single '+' only as the very first character.
 */
@Directive({
  selector: '[appDigitsOnly]',
  standalone: true,
})
export class DigitsOnlyDirective {
  private el = inject(ElementRef<HTMLInputElement>);

  @Input() appDigitsOnly: { allowLeadingPlus?: boolean } | '' = '';

  private static readonly ALLOWED_KEYS = new Set([
    'Backspace', 'Delete', 'Tab', 'Escape', 'Enter',
    'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End',
  ]);

  private get allowLeadingPlus(): boolean {
    return this.appDigitsOnly !== '' && !!this.appDigitsOnly?.allowLeadingPlus;
  }

  @HostListener('keydown', ['$event'])
  onKeyDown(event: KeyboardEvent) {
    if (DigitsOnlyDirective.ALLOWED_KEYS.has(event.key)) return;
    if ((event.ctrlKey || event.metaKey) && ['a', 'c', 'v', 'x', 'z'].includes(event.key.toLowerCase())) return;

    if (event.key === '+' && this.allowLeadingPlus) {
      const input = this.el.nativeElement;
      const atStart = (input.selectionStart ?? 0) === 0 && (input.selectionEnd ?? 0) === 0;
      if (atStart && !input.value.startsWith('+')) return;
    }

    if (!/^[0-9]$/.test(event.key)) {
      event.preventDefault();
    }
  }

  @HostListener('paste', ['$event'])
  onPaste(event: ClipboardEvent) {
    event.preventDefault();
    const pasted = event.clipboardData?.getData('text') ?? '';
    const sanitized = this.allowLeadingPlus
      ? (pasted.trim().startsWith('+') ? '+' : '') + pasted.replace(/\D/g, '')
      : pasted.replace(/\D/g, '');
    this.insertDigitsAtCursor(sanitized);
  }

  @HostListener('drop', ['$event'])
  onDrop(event: DragEvent) {
    event.preventDefault();
  }

  private insertDigitsAtCursor(digits: string) {
    const input = this.el.nativeElement;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    const newValue = input.value.slice(0, start) + digits + input.value.slice(end);

    // Native setter, not input.value = ..., so Angular's DefaultValueAccessor
    // (which patches the same property) still observes the change when the
    // 'input' event below fires — this is what keeps ngModel/formControlName
    // in sync with what the user actually sees.
    const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
    nativeSetter.call(input, newValue);
    input.dispatchEvent(new Event('input', { bubbles: true }));

    const cursor = start + digits.length;
    input.setSelectionRange(cursor, cursor);
  }
}
