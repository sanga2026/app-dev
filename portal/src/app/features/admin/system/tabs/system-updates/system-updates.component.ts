import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpEventType } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { finalize } from 'rxjs/operators';
import { ButtonComponent } from '../../../../../shared/components/ui/button/button.component';
import { ConfirmModalComponent } from '../../../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { LoadingSkeletonComponent } from '../../../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { DeploymentService } from '../../../../../core/services/deployment.service';
import { AuthService } from '../../../../auth/auth.service';
import { SystemService, UpdatePackage, UpdatesOverview } from '../../system.service';

/** The updater touches its heartbeat every minute; older than this = not running. */
const UPDATER_STALE_MS = 3 * 60_000;

/**
 * System → Updates.
 *
 * Two ways a new version arrives: "Check for updates" (server has internet)
 * or uploading the package + .sig your provider sent (USB stick). Either way
 * the API checks the signature; only genuine, newer packages can be
 * installed. Installing hands over to the updater container, which backs up
 * first and goes back to the old version by itself if the new one does not
 * start. While it runs the server restarts, so this page keeps asking until
 * it answers again with the new version.
 */
@Component({
  selector: 'app-system-updates',
  standalone: true,
  imports: [CommonModule, TranslateModule, ButtonComponent, ConfirmModalComponent, LoadingSkeletonComponent],
  templateUrl: './system-updates.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SystemUpdatesComponent implements OnInit, OnDestroy {
  private api = inject(SystemService);
  private deployment = inject(DeploymentService);
  private auth = inject(AuthService);
  private toast = inject(MessageService);
  private t = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);

  o: UpdatesOverview | null = null;
  loading = true;
  checking = false;
  downloading = false;
  uploading = false;
  uploadPct = 0;
  pkg: File | null = null;
  sig: File | null = null;
  error = '';
  confirmFor: UpdatePackage | null = null;
  installing = false;
  /** The server stopped answering while an update runs (it is restarting). */
  restarting = false;
  private startedFrom: string | null = null;
  private poll: ReturnType<typeof setTimeout> | null = null;
  readonly canManage = this.auth.hasPermission('system-maintenance', 'update');

  ngOnInit(): void { this.load(); }
  ngOnDestroy(): void { if (this.poll) clearTimeout(this.poll); }

  load(): void {
    this.api.updates().pipe(finalize(() => { this.loading = false; this.cdr.markForCheck(); })).subscribe({
      next: (o) => {
        const wasRestarting = this.restarting;
        this.restarting = false;
        if (this.startedFrom && o.currentVersion !== this.startedFrom && o.updaterJob?.state !== 'RUNNING') {
          this.toast.add({ severity: 'success', summary: this.t.instant('SYSTEM.UPDATES.INSTALLED', { version: o.currentVersion }), detail: this.t.instant('SYSTEM.UPDATES.INSTALLED_DETAIL'), life: 15000 });
          this.startedFrom = null;
          this.deployment.load().subscribe();
        } else if (wasRestarting && o.updaterJob?.state === 'FAILED') {
          this.startedFrom = null;
        }
        this.o = o;
        this.schedule();
      },
      error: () => {
        // During an update the API is restarted: keep asking.
        if (this.startedFrom || this.o?.pendingRequest || this.o?.updaterJob?.state === 'RUNNING') {
          this.restarting = true;
          this.schedule(5000);
        } else {
          this.error = this.t.instant('SYSTEM.ERROR');
        }
      },
    });
  }

  /** Ask again soon while something is happening. */
  private schedule(ms = 4000): void {
    if (this.poll) clearTimeout(this.poll);
    const busy = this.restarting || this.startedFrom || this.o?.pendingRequest || this.o?.updaterJob?.state === 'RUNNING';
    if (busy) this.poll = setTimeout(() => this.load(), ms);
  }

  get updaterRunning(): boolean {
    const at = this.o?.updaterSeenAt;
    return !!at && Date.now() - Date.parse(at) < UPDATER_STALE_MS;
  }

  get busy(): boolean {
    return !!this.o?.pendingRequest || this.o?.updaterJob?.state === 'RUNNING' || this.restarting;
  }

  /** The online check found a version that is not on the server yet. */
  get downloadable(): boolean {
    const c = this.o?.lastCheck;
    return !!c?.ok && !!c.newer && !this.o?.ready.some((p) => p.version === c.latest);
  }

  check(): void {
    this.checking = true;
    this.error = '';
    this.api.check().pipe(finalize(() => { this.checking = false; this.cdr.markForCheck(); })).subscribe({
      next: (r) => {
        this.toast.add({ severity: r.newer ? 'info' : 'success', summary: this.t.instant(r.newer ? 'SYSTEM.UPDATES.FOUND' : 'SYSTEM.UPDATES.UP_TO_DATE', { version: r.latest }) });
        this.load();
        this.deployment.load().subscribe();
      },
      error: (e) => { this.error = e?.error?.message ?? this.t.instant('SYSTEM.ERROR'); this.load(); },
    });
  }

  download(): void {
    this.downloading = true;
    this.error = '';
    this.api.download().pipe(finalize(() => { this.downloading = false; this.cdr.markForCheck(); })).subscribe({
      next: (p) => { this.toast.add({ severity: 'success', summary: this.t.instant('SYSTEM.UPDATES.DOWNLOADED', { version: p.version }) }); this.load(); },
      error: (e) => (this.error = e?.error?.message ?? this.t.instant('SYSTEM.ERROR')),
    });
  }

  pickPackage(ev: Event): void { this.pkg = (ev.target as HTMLInputElement).files?.[0] ?? null; this.error = ''; }
  pickSignature(ev: Event): void { this.sig = (ev.target as HTMLInputElement).files?.[0] ?? null; this.error = ''; }

  upload(): void {
    if (!this.pkg || !this.sig) return;
    this.uploading = true;
    this.uploadPct = 0;
    this.error = '';
    this.api.upload(this.pkg, this.sig).pipe(finalize(() => { this.uploading = false; this.cdr.markForCheck(); })).subscribe({
      next: (ev) => {
        if (ev.type === HttpEventType.UploadProgress && ev.total) {
          this.uploadPct = Math.round((ev.loaded / ev.total) * 100);
          this.cdr.markForCheck();
        } else if (ev.type === HttpEventType.Response && ev.body) {
          this.toast.add({ severity: 'success', summary: this.t.instant('SYSTEM.UPDATES.UPLOADED', { version: ev.body.version }) });
          this.pkg = null;
          this.sig = null;
          this.load();
          this.deployment.load().subscribe();
        }
      },
      error: (e) => (this.error = e?.error?.message ?? this.t.instant('SYSTEM.ERROR')),
    });
  }

  install(): void {
    const p = this.confirmFor;
    if (!p || !this.o) return;
    this.installing = true;
    this.api.install(p.file).pipe(finalize(() => { this.installing = false; this.cdr.markForCheck(); })).subscribe({
      next: () => {
        this.confirmFor = null;
        this.startedFrom = this.o!.currentVersion;
        this.toast.add({ severity: 'info', summary: this.t.instant('SYSTEM.UPDATES.STARTED', { version: p.version }), detail: this.t.instant('SYSTEM.UPDATES.STARTED_DETAIL'), life: 10000 });
        this.load();
      },
      error: (e) => { this.confirmFor = null; this.error = e?.error?.message ?? this.t.instant('SYSTEM.ERROR'); },
    });
  }

  reload(): void { location.reload(); }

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
