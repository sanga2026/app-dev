import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject, takeUntil, debounceTime, distinctUntilChanged } from 'rxjs';
import { TranslateModule } from '@ngx-translate/core';
import { AuthService } from '../../auth/auth.service';
import { formatCurrencyExact } from '../../../shared/utils/format.util';
import { BackButtonComponent } from '../../../shared/components/ui/back-button/back-button.component';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';

/** Mirrors the API's Breakdown (DashboardBreakdownService). */
interface Breakdown {
  key: string;
  title: string;
  titleParams?: Record<string, any>;
  total: number;
  totalIsPercent?: boolean;
  totalIsCount?: boolean;
  count: number;
  rows: any[];
  page: { offset: number; limit: number; search: string; matchCount: number; matchSum: number | null; hasMore: boolean } | null;
  columns: { key: string; label: string; kind: 'text' | 'money' | 'date' | 'number' | 'type' | 'code' }[];
  sumColumn?: string;
  formula?: { label: string; sign: string; amount: number; key?: string; keyParams?: Record<string, string> }[];
  crossChecks: { label: string; params?: Record<string, any>; amount: number; matches: boolean; route: string[]; query?: Record<string, string>; isCount?: boolean }[];
  period?: { label: string; from: string | null; to: string | null };
}

/**
 * "How did the dashboard get this number?" — opened by clicking any figure
 * on the branch or bank dashboard. Shows the total exactly as the tile
 * showed it, every record that adds up to it (each one clickable), and the
 * other places in the app — the ledger head, reconciliation — where the
 * same figure can be confirmed.
 */
@Component({
  selector: 'app-figure-breakdown',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TranslateModule, BackButtonComponent, RecordCountComponent, InfiniteScrollDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './figure-breakdown.component.html',
})
export class FigureBreakdownComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private auth = inject(AuthService);
  private cdr = inject(ChangeDetectorRef);
  private settings = inject(GlobalSettingsService);
  private destroy$ = new Subject<void>();
  private search$ = new Subject<string>();

  readonly money = formatCurrencyExact;
  data: Breakdown | null = null;
  /** Rows loaded so far — pages are appended as the list scrolls. */
  rows: any[] = [];
  loading = true;
  loadingMore = false;
  error = '';
  search = '';
  private key = '';
  private params = new HttpParams();
  /** Query params the dashboard passed (period, branch…), kept for sub-links. */
  scopeQuery: Record<string, string> = {};

  get isBranchUser(): boolean {
    const p = this.auth.getUserProfile();
    return !!p?.branchId;
  }

  get dashboardRoute(): string { return this.isBranchUser ? '/branch/dashboard' : '/dashboard'; }

  ngOnInit() {
    this.route.paramMap.pipe(takeUntil(this.destroy$)).subscribe(() => this.load());
    this.route.queryParamMap.pipe(takeUntil(this.destroy$)).subscribe(() => this.load());
    // Searching runs on the server across every record, not just the loaded page.
    this.search$.pipe(debounceTime(350), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe(() => this.fetch(false));
  }

  onSearch(v: string) { this.search = v; this.search$.next(v.trim()); }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  private load() {
    this.key = this.route.snapshot.paramMap.get('key') ?? '';
    const qp = this.route.snapshot.queryParamMap;
    let params = new HttpParams();
    this.scopeQuery = {};
    for (const k of ['period', 'from', 'to', 'bankId', 'branchId', 'type', 'family', 'bucket', 'status']) {
      const v = qp.get(k);
      if (v) { params = params.set(k, v); if (k !== 'type' && k !== 'bucket' && k !== 'status') this.scopeQuery[k] = v; }
    }
    this.params = params;
    this.search = '';
    this.data = null;
    this.fetch(false);
  }

  /** First page (fresh) or the next page (appended), like every other list. */
  fetch(more: boolean) {
    if (more && (this.loadingMore || !this.data?.page?.hasMore)) return;
    const offset = more ? this.rows.length : 0;
    let params = this.params
      .set('limit', String(this.settings.getDefaultPageSize()))
      .set('offset', String(offset));
    if (this.search.trim()) params = params.set('search', this.search.trim());
    if (more) this.loadingMore = true; else if (!this.data) this.loading = true;
    this.error = '';
    this.cdr.markForCheck();
    this.http.get<Breakdown>(`/dashboard/breakdown/${encodeURIComponent(this.key)}`, { params })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (d) => {
          this.data = d;
          this.rows = more ? [...this.rows, ...d.rows] : d.rows;
          this.loading = false; this.loadingMore = false;
          this.cdr.markForCheck();
        },
        error: (e) => {
          this.error = e?.error?.message ?? 'Could not load this figure.';
          this.loading = false; this.loadingMore = false;
          this.cdr.markForCheck();
        },
      });
  }

  refresh() { this.fetch(false); }

  /** How many records match (all of them without a search). */
  get matchCount(): number { return this.data?.page?.matchCount ?? this.data?.count ?? 0; }

  /**
   * The footer figure: the sum over EVERY matching record on the server, not
   * just the rows loaded so far — with no search it is the dashboard figure.
   */
  get footerSum(): number {
    if (!this.data) return 0;
    if (this.data.page?.matchSum != null) return this.data.page.matchSum;
    const col = this.data.sumColumn;
    return col ? this.rows.reduce((s, r) => s + Number(r[col] ?? 0), 0) : 0;
  }

  get footerMatches(): boolean {
    return !!this.data && !this.search.trim() && Math.abs(this.footerSum - this.data.total) < 0.011;
  }

  /** The account (or loan account) page for a row, at the right path for this user. */
  rowLink(r: any): any[] | null {
    // A loan application with no account yet (pending, rejected) opens the application.
    if (r?.loanId && !r?.accountId) return ['/loans', r.loanId];
    if (r?.ticketId) return ['/tickets', r.ticketId];
    if (r?.customerId && !r?.accountId) {
      if (this.isBranchUser) return ['/branch/customers', r.customerId];
      const bank = this.scopeQuery['bankId'] || this.auth.getUserProfile()?.bankId;
      return bank && r.branchId ? ['/banks', bank, 'branches', r.branchId, 'customers', r.customerId] : null;
    }
    if (!r?.accountId) return null;
    if (this.isBranchUser) return ['/branch/accounts', r.accountId];
    const bankId = this.scopeQuery['bankId'] || this.auth.getUserProfile()?.bankId;
    if (!bankId || !r.branchId) return null;
    return ['/banks', bankId, 'branches', r.branchId, 'accounts', r.accountId];
  }

  openRow(r: any) {
    const link = this.rowLink(r);
    if (link) this.router.navigate(link);
    else if (r?.headId) this.router.navigate(['/ledger'], { queryParams: { tab: 'SCHEDULES', head: r.headId } });
  }

  formulaLink(f: { key?: string; keyParams?: Record<string, string> }) {
    if (!f.key) return;
    this.router.navigate(['/figures', f.key], { queryParams: { ...this.scopeQuery, ...(f.keyParams ?? {}) } });
  }

  isNegative(v: any): boolean { return Number(v) < 0; }

  /** A status code as people say it: IN_PROGRESS → "In progress". */
  pretty(code: any): string {
    const c = String(code ?? '');
    return c ? c.charAt(0) + c.slice(1).toLowerCase().replace(/_/g, ' ') : '';
  }
}
