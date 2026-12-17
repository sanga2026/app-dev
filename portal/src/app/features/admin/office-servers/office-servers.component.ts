import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { finalize } from 'rxjs/operators';
import { AuthService } from '../../auth/auth.service';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';

interface OfficeServer {
  bankId: string;
  bankName: string;
  city: string | null;
  state: string | null;
  isActive: boolean;
  onboardedAt: string;
  licenceId: string | null;
  maxBranches: number | null;
  validFrom: string | null;
  validUntil: string | null;
  lastSeenAt: string | null;
  lastSeenVersion: string | null;
  licenceCount: number;
  daysLeft: number | null;
  licenceState: 'NONE' | 'EXPIRED' | 'EXPIRING' | 'VALID';
}

interface Release {
  id: string;
  version: string;
  file: string;
  url: string;
  sha256: string;
  notes: string | null;
  withdrawn: boolean;
  publishedAt: string;
}

/**
 * Platform → Office servers: every bank that runs on its own server, its
 * licence and the version it last reported, and the releases we publish to
 * the update feed those servers check.
 */
@Component({
  selector: 'app-office-servers',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TranslateModule, ButtonComponent, LoadingSkeletonComponent, ConfirmModalComponent],
  templateUrl: './office-servers.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OfficeServersComponent implements OnInit {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private toast = inject(MessageService);
  private translate = inject(TranslateService);
  private auth = inject(AuthService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  readonly canManage = this.auth.hasPermission('platform-customers', 'update');

  tab: 'servers' | 'releases' = 'servers';
  servers: OfficeServer[] = [];
  signingReady = false;
  releases: Release[] = [];
  latest: string | null = null;
  loading = false;

  showPublish = false;
  publishing = false;
  feedText = '';
  releaseNotes = '';

  ngOnInit() {
    this.tab = this.route.snapshot.queryParamMap.get('tab') === 'releases' ? 'releases' : 'servers';
    this.load();
  }

  setTab(t: 'servers' | 'releases') {
    this.tab = t;
    this.router.navigate([], { relativeTo: this.route, queryParams: { tab: t === 'servers' ? null : t }, replaceUrl: true });
    this.load();
  }

  load() {
    this.loading = true;
    if (this.tab === 'servers') {
      this.http.get<any>('/platform/office-servers')
        .pipe(finalize(() => { this.loading = false; this.cdr.markForCheck(); }))
        .subscribe({
          next: (res) => { this.servers = res?.data ?? []; this.signingReady = !!res?.signingReady; },
          error: (err) => this.fail(err),
        });
    } else {
      this.http.get<any>('/platform/releases')
        .pipe(finalize(() => { this.loading = false; this.cdr.markForCheck(); }))
        .subscribe({
          next: (res) => {
            this.releases = res?.data ?? [];
            this.latest = this.releases.find((r) => !r.withdrawn)?.version ?? null;
          },
          error: (err) => this.fail(err),
        });
    }
  }

  stateClass(s: OfficeServer['licenceState']): string {
    return { VALID: 'badge-green', EXPIRING: 'badge-amber', EXPIRED: 'badge-red', NONE: 'badge-gray' }[s];
  }

  /** Not heard from in 7+ days (or never): the office may have no internet, or the server is off. */
  quiet(s: OfficeServer): boolean {
    return !s.lastSeenAt || Date.now() - Date.parse(s.lastSeenAt) > 7 * 86_400_000;
  }

  openPublish() {
    this.feedText = '';
    this.releaseNotes = '';
    this.showPublish = true;
  }

  /** Paste the feed entry package-offline.sh prints ({ version, file, url, sha256, signature }). */
  publish() {
    let entry: any;
    try {
      entry = JSON.parse(this.feedText);
    } catch {
      this.toast.add({ severity: 'warn', summary: this.translate.instant('OFFICE_SERVERS.FEED_NOT_JSON') });
      return;
    }
    const body = {
      version: entry?.version, file: entry?.file, url: entry?.url, sha256: entry?.sha256, signature: entry?.signature,
      notes: (this.releaseNotes || entry?.notes || '').trim() || undefined,
      publishedAt: entry?.publishedAt || undefined,
    };
    this.publishing = true;
    this.http.post<any>('/platform/releases', body)
      .pipe(finalize(() => { this.publishing = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.showPublish = false;
          this.toast.add({ severity: 'success', summary: this.translate.instant('OFFICE_SERVERS.PUBLISHED', { v: body.version }) });
          this.load();
        },
        error: (err) => this.fail(err),
      });
  }

  toggleWithdrawn(r: Release) {
    this.http.patch<any>(`/platform/releases/${r.id}`, { withdrawn: !r.withdrawn }).subscribe({
      next: () => {
        this.toast.add({ severity: 'success', summary: this.translate.instant(r.withdrawn ? 'OFFICE_SERVERS.RESTORED' : 'OFFICE_SERVERS.WITHDRAWN', { v: r.version }) });
        this.load();
      },
      error: (err) => this.fail(err),
    });
  }

  private fail(err: any) {
    const m = err?.error?.message;
    this.toast.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: Array.isArray(m) ? m[0] : m });
  }
}
