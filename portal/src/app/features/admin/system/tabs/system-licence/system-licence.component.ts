import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { finalize } from 'rxjs/operators';
import { ButtonComponent } from '../../../../../shared/components/ui/button/button.component';
import { LoadingSkeletonComponent } from '../../../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { DeploymentService } from '../../../../../core/services/deployment.service';
import { AuthService } from '../../../../auth/auth.service';
import { LicenceStatus, SystemService } from '../../system.service';

/** System → Licence: what the licence allows, and installing a new licence file. */
@Component({
  selector: 'app-system-licence',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ButtonComponent, LoadingSkeletonComponent],
  templateUrl: './system-licence.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SystemLicenceComponent implements OnInit {
  private api = inject(SystemService);
  private deployment = inject(DeploymentService);
  private auth = inject(AuthService);
  private toast = inject(MessageService);
  private t = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);

  status: LicenceStatus | null = null;
  loading = true;
  installing = false;
  text = '';
  fileName = '';
  error = '';
  readonly canInstall = this.auth.hasPermission('system-maintenance', 'update');

  ngOnInit(): void { this.load(); }

  load(): void {
    this.loading = true;
    this.api.licence().pipe(finalize(() => { this.loading = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (s) => (this.status = s), error: (e) => (this.error = e?.error?.message ?? '') });
  }

  /** A .lic file chosen from the PC or a USB stick: read it into the box. */
  pick(ev: Event): void {
    const f = (ev.target as HTMLInputElement).files?.[0];
    if (!f) return;
    this.error = '';
    if (f.size > 64 * 1024) { this.error = this.t.instant('SYSTEM.LICENCE.TOO_BIG'); this.cdr.markForCheck(); return; }
    this.fileName = f.name;
    f.text().then((s) => { this.text = s; this.cdr.markForCheck(); });
  }

  install(): void {
    if (!this.text.trim()) return;
    this.installing = true;
    this.error = '';
    this.api.installLicence(this.text.trim())
      .pipe(finalize(() => { this.installing = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (s) => {
          this.status = s;
          this.text = '';
          this.fileName = '';
          this.deployment.load().subscribe(); // banner + sidebar
          this.toast.add({
            severity: 'success', summary: this.t.instant('SYSTEM.LICENCE.INSTALLED'),
            detail: this.t.instant('SYSTEM.LICENCE.INSTALLED_DETAIL', { licensee: s.licence?.licensee, date: this.display(s.licence?.validUntil ?? null) }),
          });
        },
        error: (e) => (this.error = e?.error?.message ?? this.t.instant('SYSTEM.ERROR')),
      });
  }

  badge(state: string): string {
    return ({ VALID: 'badge-green', TRIAL: 'badge-blue', EXPIRING: 'badge-amber', GRACE: 'badge-amber', EXPIRED: 'badge-red' } as Record<string, string>)[state] ?? 'badge-gray';
  }

  display(ymd: string | null): string {
    if (!ymd) return '—';
    return new Date(ymd.length === 10 ? ymd + 'T00:00:00' : ymd).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }
}
