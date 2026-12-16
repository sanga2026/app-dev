import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { finalize } from 'rxjs/operators';
import { ButtonComponent } from '../../../../../shared/components/ui/button/button.component';
import { LoadingSkeletonComponent } from '../../../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { AuthService } from '../../../../auth/auth.service';
import { BackupsOverview, SystemService } from '../../system.service';

/** A nightly backup older than this is shown as a problem. */
const STALE_MS = 36 * 3600_000;

/**
 * System → Backups: the nightly backups on this server, the second copy on
 * the backup disk (and the cloud bucket if set up), "Back up now", and the
 * email/SMS messages still waiting to be sent.
 */
@Component({
  selector: 'app-system-backups',
  standalone: true,
  imports: [CommonModule, TranslateModule, ButtonComponent, LoadingSkeletonComponent],
  templateUrl: './system-backups.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SystemBackupsComponent implements OnInit {
  private api = inject(SystemService);
  private auth = inject(AuthService);
  private toast = inject(MessageService);
  private t = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);

  b: BackupsOverview | null = null;
  loading = true;
  backingUp = false;
  sending = false;
  error = '';
  readonly canManage = this.auth.hasPermission('system-maintenance', 'update');

  ngOnInit(): void { this.load(); }

  load(): void {
    this.loading = true;
    this.api.backups().pipe(finalize(() => { this.loading = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (b) => (this.b = b), error: (e) => (this.error = e?.error?.message ?? this.t.instant('SYSTEM.ERROR')) });
  }

  get stale(): boolean {
    return !this.b?.lastSuccess || Date.now() - Date.parse(this.b.lastSuccess) > STALE_MS;
  }

  get waiting(): number { return this.b?.messages?.['PENDING'] ?? 0; }
  get gaveUp(): number { return this.b?.messages?.['GAVE_UP'] ?? 0; }

  backupNow(): void {
    this.backingUp = true;
    this.error = '';
    this.api.runBackup().pipe(finalize(() => { this.backingUp = false; this.cdr.markForCheck(); })).subscribe({
      next: () => this.toast.add({ severity: 'info', summary: this.t.instant('SYSTEM.BACKUPS.STARTED'), detail: this.t.instant('SYSTEM.BACKUPS.STARTED_DETAIL') }),
      error: (e) => (this.error = e?.error?.message ?? this.t.instant('SYSTEM.ERROR')),
    });
  }

  sendNow(): void {
    this.sending = true;
    this.api.retryMessages().pipe(finalize(() => { this.sending = false; this.cdr.markForCheck(); })).subscribe({
      next: (r) => {
        this.toast.add({ severity: r.failed ? 'warn' : 'success', summary: this.t.instant('SYSTEM.BACKUPS.SENT', { sent: r.sent, failed: r.failed }) });
        this.load();
      },
      error: (e) => (this.error = e?.error?.message ?? this.t.instant('SYSTEM.ERROR')),
    });
  }

  size(n: number): string {
    if (n >= 1 << 30) return (n / (1 << 30)).toFixed(2) + ' GB';
    if (n >= 1 << 20) return (n / (1 << 20)).toFixed(1) + ' MB';
    return Math.max(1, Math.round(n / 1024)) + ' KB';
  }

  when(iso: string | null | undefined): string {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
}
