import { AuthService } from '../../../../features/auth/auth.service';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { finalize } from 'rxjs/operators';
import { DonutChartComponent, DonutSlice } from '../../charts/donut-chart/donut-chart.component';
import { CountUpDirective } from '../../../directives/count-up.directive';
import { TimeAgoPipe } from '../../../pipes/time-ago.pipe';

export interface CustomerSummary {
  banks: { total: number; cloud: number; onPremise: number; cloudLive: number; cloudSettingUp: number; cloudSuspended: number; onPremiseStopped: number; newThisMonth: number; newOnPremiseThisMonth: number };
  branches: { total: number; active: number; suspended: number; notYetActive: number };
  users: { total: number; activeLast30Days: number };
  licences: { licensed: number; valid: number; expiring60: number; expired: number; seenLast7Days: number; unlicensed: number };
  officeServerVersions: { version: string; banks: number }[];
  latestRelease: string | null;
  last30Days: Record<string, number>;
  reasons: { action: string; reasonCode: string; n: number }[];
  recent: { id: string; bankId: string; bankName: string; branchName: string | null; action: string; reasonCode: string | null; note: string | null; actorName: string | null; createdAt: string }[];
}

interface Tone { icon: string; bg: string; fg: string }

/** Icon and colour per life event: green = switched on, red = switched off. */
const TONES: Record<string, Tone> = {
  ONBOARDED:          { icon: 'pi-plus',         bg: 'bg-primary-50 dark:bg-primary-900/30', fg: 'text-primary-600 dark:text-primary-400' },
  DEPLOYED:           { icon: 'pi-play',         bg: 'bg-emerald-50 dark:bg-emerald-900/30', fg: 'text-emerald-600 dark:text-emerald-400' },
  REACTIVATED:        { icon: 'pi-refresh',      bg: 'bg-emerald-50 dark:bg-emerald-900/30', fg: 'text-emerald-600 dark:text-emerald-400' },
  BRANCH_DEPLOYED:    { icon: 'pi-play',         bg: 'bg-emerald-50 dark:bg-emerald-900/30', fg: 'text-emerald-600 dark:text-emerald-400' },
  BRANCH_REACTIVATED: { icon: 'pi-refresh',      bg: 'bg-emerald-50 dark:bg-emerald-900/30', fg: 'text-emerald-600 dark:text-emerald-400' },
  SUSPENDED:          { icon: 'pi-pause',        bg: 'bg-rose-50 dark:bg-rose-900/30',       fg: 'text-rose-600 dark:text-rose-400' },
  BRANCH_SUSPENDED:   { icon: 'pi-pause',        bg: 'bg-rose-50 dark:bg-rose-900/30',       fg: 'text-rose-600 dark:text-rose-400' },
  UNDEPLOYED:         { icon: 'pi-stop',         bg: 'bg-rose-50 dark:bg-rose-900/30',       fg: 'text-rose-600 dark:text-rose-400' },
  HOSTING_CHANGED:    { icon: 'pi-arrow-right-arrow-left', bg: 'bg-amber-50 dark:bg-amber-900/30', fg: 'text-amber-600 dark:text-amber-400' },
  LICENCE_ISSUED:     { icon: 'pi-key',          bg: 'bg-teal-50 dark:bg-teal-900/30',       fg: 'text-teal-600 dark:text-teal-400' },
};
const DEFAULT_TONE: Tone = { icon: 'pi-circle', bg: 'bg-slate-100 dark:bg-slate-800', fg: 'text-slate-500' };

/**
 * Platform dashboard: our customers split by where they run (cloud or their
 * own office server), their state, office-server licences and versions,
 * and why banks and branches were suspended or undeployed.
 */
@Component({
  selector: 'app-customer-analytics',
  standalone: true,
  imports: [CommonModule, RouterModule, TranslateModule, DonutChartComponent, CountUpDirective, TimeAgoPipe],
  templateUrl: './customer-analytics.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CustomerAnalyticsComponent implements OnInit {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private translate = inject(TranslateService);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);
  private authService = inject(AuthService);
  /** The bank admins list is the platform owner's (banks.viewAdmin). */
  readonly canSeeBankAdmins = this.authService.hasPermission('banks', 'viewAdmin' as any);

  data: CustomerSummary | null = null;
  loading = true;
  failed = false;
  /** Bars start at 0 and grow once drawn, so they animate in. */
  grown = false;
  showAllRecent = false;
  readonly recentLimit = 6;

  hostingSlices: DonutSlice[] = [];
  cloudSlices: DonutSlice[] = [];
  licenceSlices: DonutSlice[] = [];
  cloudMeters: { label: string; value: number; total: number; hex: string }[] = [];

  ngOnInit() {
    this.http.get<any>('/platform/customers/summary')
      .pipe(finalize(() => { this.loading = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          this.data = res?.data ?? null;
          this.buildCharts();
          setTimeout(() => { this.grown = true; this.cdr.markForCheck(); }, 60);
        },
        error: () => { this.failed = true; },
      });
    this.translate.onLangChange.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => { this.buildCharts(); this.cdr.markForCheck(); });
  }

  private buildCharts() {
    const d = this.data;
    if (!d) return;
    const t = (k: string) => this.translate.instant(k);
    const keep = (s: DonutSlice[]) => s.filter((x) => x.count > 0);
    this.hostingSlices = keep([
      { label: t('BANKS.HOSTING.CLOUD'), count: d.banks.cloud, hex: '#2952ff', key: 'CLOUD' },
      { label: t('BANKS.HOSTING.ON_PREMISE_SHORT'), count: d.banks.onPremise, hex: '#0d9488', key: 'ON_PREMISE' },
    ]);
    this.cloudSlices = keep([
      { label: t('CUSTOMERS.LIVE'), count: d.banks.cloudLive, hex: '#10b981' },
      { label: t('CUSTOMERS.SETTING_UP'), count: d.banks.cloudSettingUp, hex: '#f59e0b' },
      { label: t('CUSTOMERS.SUSPENDED'), count: d.banks.cloudSuspended, hex: '#ef4444' },
    ]);
    this.licenceSlices = keep([
      { label: t('CUSTOMERS.LICENCE_VALID'), count: d.licences.valid, hex: '#10b981' },
      { label: t('CUSTOMERS.LICENCE_EXPIRING'), count: d.licences.expiring60, hex: '#f59e0b' },
      { label: t('CUSTOMERS.LICENCE_EXPIRED'), count: d.licences.expired, hex: '#ef4444' },
      { label: t('CUSTOMERS.NO_LICENCE'), count: d.licences.unlicensed, hex: '#94a3b8' },
    ]);
    this.cloudMeters = [
      { label: 'CUSTOMERS.BRANCHES', value: d.branches.active, total: d.branches.total, hex: '#10b981' },
      { label: 'CUSTOMERS.USERS_ACTIVE', value: d.users.activeLast30Days, total: d.users.total, hex: '#2952ff' },
    ];
  }

  /** Clicking a hosting slice opens the banks list filtered to it. */
  openHosting(s: DonutSlice) {
    if (s.key) this.router.navigate(['/banks'], { queryParams: { hosting: s.key } });
  }

  tone(action: string): Tone {
    return TONES[action] ?? DEFAULT_TONE;
  }

  get recentShown() {
    const r = this.data?.recent ?? [];
    return this.showAllRecent ? r : r.slice(0, this.recentLimit);
  }

  pct(part: number, whole: number): number {
    return whole ? Math.min(100, Math.round((part / whole) * 100)) : 0;
  }

  /** Office servers not on the newest release (they need an update). */
  get behind(): number {
    const d = this.data;
    if (!d?.latestRelease) return 0;
    return d.officeServerVersions.filter((v) => v.version !== d.latestRelease).reduce((n, v) => n + v.banks, 0);
  }

  get suspensions30(): number {
    const l = this.data?.last30Days ?? {};
    return (l['SUSPENDED'] ?? 0) + (l['UNDEPLOYED'] ?? 0) + (l['BRANCH_SUSPENDED'] ?? 0);
  }

  get topReasons() {
    return (this.data?.reasons ?? []).slice(0, 5);
  }

  get maxReason(): number {
    return Math.max(1, ...this.topReasons.map((r) => r.n));
  }
}
