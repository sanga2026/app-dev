import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { WorkingDateService } from '../../../core/services/working-date.service';

/**
 * The loud reminder under the header on every page while a sign-in works on
 * a past date — deliberately persistent (like the support-access banner):
 * nobody should post to 1 March thinking it is today.
 */
@Component({
  selector: 'app-working-date-banner',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './working-date-banner.component.html',
})
export class WorkingDateBannerComponent {
  readonly wd = inject(WorkingDateService);
  private router = inject(Router);
  private msg = inject(MessageService);
  private translate = inject(TranslateService);
  busy = false;

  backToToday() {
    if (this.busy) return;
    this.busy = true;
    this.wd.set(null).subscribe({
      next: () => {
        this.busy = false;
        this.msg.add({
          severity: 'success',
          summary: this.translate.instant('WORKING_DATE.RESET_TITLE'),
          detail: this.translate.instant('WORKING_DATE.RESET_DETAIL'),
        });
        const url = this.router.url;
        this.router.navigateByUrl('/', { skipLocationChange: true }).then(() => this.router.navigateByUrl(url));
      },
      error: (err) => {
        this.busy = false;
        this.msg.add({
          severity: 'error',
          summary: this.translate.instant('COMMON.ERROR'),
          detail: err?.error?.message ?? this.translate.instant('COMMON.ERRORS.GENERIC'),
        });
      },
    });
  }

  display(d: string): string {
    const [y, m, day] = d.split('-').map(Number);
    const lang = this.translate.currentLang;
    return new Date(y, m - 1, day).toLocaleDateString(lang === 'kn' ? 'kn-IN' : lang === 'hi' ? 'hi-IN' : 'en-IN', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    });
  }
}
