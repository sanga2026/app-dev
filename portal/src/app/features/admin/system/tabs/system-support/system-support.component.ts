import { ChangeDetectionStrategy, ChangeDetectorRef, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { finalize } from 'rxjs/operators';
import { ButtonComponent } from '../../../../../shared/components/ui/button/button.component';
import { SystemService } from '../../system.service';

/**
 * System → Support: one file with everything the provider needs to help
 * (version, licence, backups, waiting messages, recent errors). No
 * passwords, no customer data. Sent by email or WhatsApp when the server
 * has no remote access.
 */
@Component({
  selector: 'app-system-support',
  standalone: true,
  imports: [CommonModule, TranslateModule, ButtonComponent],
  templateUrl: './system-support.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SystemSupportComponent {
  private api = inject(SystemService);
  private t = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);

  busy = false;
  error = '';

  download(): void {
    this.busy = true;
    this.error = '';
    this.api.supportFile().pipe(finalize(() => { this.busy = false; this.cdr.markForCheck(); })).subscribe({
      next: (blob) => {
        const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `banking-os-support-${stamp}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      },
      error: () => (this.error = this.t.instant('SYSTEM.ERROR')),
    });
  }
}
