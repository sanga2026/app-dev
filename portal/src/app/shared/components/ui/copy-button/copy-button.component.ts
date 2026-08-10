import { Component, Input, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';

/**
 * Small icon-only button that copies `value` to the clipboard and flashes a
 * checkmark + toast for ~1.5s. Meant to sit inline next to any identifier a
 * user would realistically want to paste elsewhere — account/loan/transaction
 * numbers, IFSC codes, usernames — not on free-text fields nobody copies.
 */
@Component({
  selector: 'app-copy-button',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './copy-button.component.html',
})
export class CopyButtonComponent {
  private readonly msg = inject(MessageService);
  private readonly translate = inject(TranslateService);

  @Input({ required: true }) value = '';
  /** Shown in the toast, e.g. "Account number" — kept short. */
  @Input() label = '';

  justCopied = false;

  copy(event: MouseEvent) {
    event.stopPropagation(); // rows this sits in are often clickable (navigate to detail)
    if (!this.value) return;
    navigator.clipboard.writeText(this.value).then(() => {
      this.justCopied = true;
      setTimeout(() => (this.justCopied = false), 1500);
      this.msg.add({
        severity: 'success',
        summary: this.translate.instant('COMMON.MISC.COPIED_TITLE'),
        detail: this.label
          ? this.translate.instant('COMMON.MISC.COPIED_LABEL', { label: this.label })
          : this.translate.instant('COMMON.MISC.COPIED'),
        life: 1800,
      });
    });
  }
}
