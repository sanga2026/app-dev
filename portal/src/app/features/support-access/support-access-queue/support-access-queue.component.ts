import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject, takeUntil, finalize, debounceTime } from 'rxjs';

import { AuthService } from '../../auth/auth.service';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { EmptyStateComponent } from '../../../shared/components/ui/empty-state/empty-state.component';
import { SupportAccessDetailModalComponent } from '../../../shared/components/support-access/support-access-detail-modal.component';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import { RealtimeService } from '../../../core/services/realtime.service';
import { SupportAccessGrant, SupportAccessStatusLabel, grantStatusLabel, grantActorName, areaKey, durationParts } from '../../../shared/components/support-access/support-access.types';
import { ActivatedRoute, Router } from '@angular/router';

/**
 * Bank Admin's / Branch Manager's own approval queue — which endpoint it
 * hits and what it enables depends entirely on the logged-in viewer's own
 * scope, resolved once from AuthService (no route param — this is always
 * "MY bank's" or "MY branch's" queue, matching the pattern the bank/branch
 * billing shortcuts already use). A branch-scoped viewer sees ONLY requests
 * targeting their own branch (findForBranch); a bank-scoped (no branchId)
 * viewer sees their bank's full history including branch-targeted rows for
 * oversight, but can only decide the bank-wide ones — a branch-targeted
 * request is that branch manager's call alone (SupportAccessService.
 * assertDecider() re-enforces this server-side regardless of what the UI
 * shows/hides).
 */
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';

@Component({
  selector: 'app-support-access-queue',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ConfirmModalComponent, LoadingSkeletonComponent, EmptyStateComponent, SupportAccessDetailModalComponent, RecordCountComponent, SearchSelectComponent, InfiniteScrollDirective],
  templateUrl: './support-access-queue.component.html',
  host: { class: 'block h-full' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SupportAccessQueueComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private messageService = inject(MessageService);
  private translate = inject(TranslateService);
  private authService = inject(AuthService);
  private realtimeService = inject(RealtimeService);
  private destroy$ = new Subject<void>();

  public isLoading = false;
  public grants: SupportAccessGrant[] = [];
  public isBranchScoped = false;

  readonly statusLabel = grantStatusLabel;
  readonly actorName = grantActorName;

  private _statusFilter = '';
  /** Filtered on the server, so the count and paging stay true. */
  public get statusFilter(): string { return this._statusFilter; }
  public set statusFilter(v: string) {
    if (v === this._statusFilter) return;
    this._statusFilter = v;
    this.load();
  }
  public total = 0;
  public isLoadingMore = false;
  private readonly pageSize = 25;
  get hasMore(): boolean { return this.grants.length < this.total; }
  private static readonly STATUSES: SupportAccessStatusLabel[] = ['PENDING', 'ACTIVE', 'DENIED', 'EXPIRED', 'REVOKED'];
  /** Filled in ngOnInit in the screen's language. */
  public statusOptions: SearchSelectOption[] = [];
  private watchStatusLabels() {
    const keys = SupportAccessQueueComponent.STATUSES.map((s) => 'SUPPORT_ACCESS.STATUS_' + s);
    this.translate.stream(keys).pipe(takeUntil(this.destroy$)).subscribe((t: Record<string, string>) => {
      this.statusOptions = SupportAccessQueueComponent.STATUSES.map((s) => ({ value: s, label: t['SUPPORT_ACCESS.STATUS_' + s] }));
      this.cdr.markForCheck();
    });
  }

  public get filteredGrants(): SupportAccessGrant[] { return this.grants; }

  /** The three-step explainer at the top of the page. */
  readonly howSteps = [
    { icon: 'pi-send', title: 'SUPPORT_ACCESS.HOW.ASK_TITLE', body: 'SUPPORT_ACCESS.HOW.ASK_BODY' },
    { icon: 'pi-check-circle', title: 'SUPPORT_ACCESS.HOW.DECIDE_TITLE', body: 'SUPPORT_ACCESS.HOW.DECIDE_BODY' },
    { icon: 'pi-eye', title: 'SUPPORT_ACCESS.HOW.TRACK_TITLE', body: 'SUPPORT_ACCESS.HOW.TRACK_BODY' },
  ];
  readonly statusTabs = [
    { value: '', label: 'COMMON.FILTERS.ALL', icon: 'pi-list' },
    { value: 'PENDING', label: 'SUPPORT_ACCESS.STATUS_PENDING', icon: 'pi-hourglass' },
    { value: 'ACTIVE', label: 'SUPPORT_ACCESS.STATUS_ACTIVE', icon: 'pi-unlock' },
    { value: 'DENIED', label: 'SUPPORT_ACCESS.STATUS_DENIED', icon: 'pi-times-circle' },
    { value: 'EXPIRED', label: 'SUPPORT_ACCESS.STATUS_EXPIRED', icon: 'pi-history' },
    { value: 'REVOKED', label: 'SUPPORT_ACCESS.STATUS_REVOKED', icon: 'pi-ban' },
  ];
  readonly borderOf: Record<string, string> = {
    PENDING: 'border-l-amber-400', ACTIVE: 'border-l-emerald-500', DENIED: 'border-l-rose-400',
    EXPIRED: 'border-l-slate-300', REVOKED: 'border-l-rose-400',
  };
  readonly iconBg: Record<string, string> = {
    PENDING: 'bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-300',
    ACTIVE: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-300',
    DENIED: 'bg-rose-50 text-rose-600 dark:bg-rose-900/30 dark:text-rose-300',
    EXPIRED: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-300',
    REVOKED: 'bg-rose-50 text-rose-600 dark:bg-rose-900/30 dark:text-rose-300',
  };
  readonly statusIcon: Record<string, string> = {
    PENDING: 'pi-hourglass', ACTIVE: 'pi-unlock', DENIED: 'pi-times-circle', EXPIRED: 'pi-history', REVOKED: 'pi-ban',
  };
  trackGrant = (_: number, g: SupportAccessGrant) => g.id;

  public showDetailModal = false;
  public selectedGrant: SupportAccessGrant | null = null;

  public showRevokeModal = false;
  public isRevoking = false;
  private pendingRevokeId: string | null = null;

  public showDenyModal = false;
  public denyReason = '';
  private pendingDenyId: string | null = null;

  public isDeciding = false;

  public showApproveModal = false;
  public approveNote = '';
  public approveTarget: SupportAccessGrant | null = null;
  readonly areaKey = areaKey;
  readonly durationParts = durationParts;
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private openGrantId: string | null = null;

  private hasUpdatePermission = false;

  ngOnInit() {
    this.watchStatusLabels();
    this.hasUpdatePermission = this.authService.hasPermission('support-access', 'update');
    const profile = this.authService.getUserProfile();
    this.isBranchScoped = !!profile?.branchId;
    // A notification links straight to one request — also when this page is
    // already open (the bell then only changes ?grant=).
    this.openGrantId = this.route.snapshot.queryParamMap.get('grant');
    this.load();
    this.route.queryParamMap.pipe(takeUntil(this.destroy$)).subscribe((m) => {
      const id = m.get('grant');
      if (id && id !== this.openGrantId && !this.isLoading) this.openLinkedGrant(id);
    });

    // Live-refresh the queue whenever a request for this bank changes —
    // a new PENDING request lands, a colleague on another tab decides one,
    // or a grant simply expires — see SupportAccessService
    // .broadcastGrantChange(). Scoped to this viewer's own bank so an
    // unrelated bank's activity elsewhere doesn't trigger a pointless
    // re-fetch here.
    this.realtimeService.onResource('support-access')
      .pipe(debounceTime(300), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (!profile?.bankId || event.bankId === profile.bankId) this.load();
      });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private listUrl(): string | null {
    const profile = this.authService.getUserProfile();
    if (!profile?.bankId) return null;
    return profile.branchId
      ? `/banks/${profile.bankId}/branches/${profile.branchId}/support-access`
      : `/banks/${profile.bankId}/support-access`;
  }

  private query(offset: number, extra: Record<string, string> = {}) {
    const params: Record<string, string> = { limit: String(this.pageSize), offset: String(offset), ...extra };
    if (this.statusFilter && !extra['id']) params['status'] = this.statusFilter;
    return this.http.get<any>(this.listUrl()!, { params });
  }

  /** First page again (filter change, refresh, live update). */
  load() {
    if (!this.listUrl()) return;
    this.isLoading = true;
    this.cdr.markForCheck();
    this.query(0)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          const d = res.data ?? res;
          this.grants = d.items ?? [];
          this.total = d.total ?? this.grants.length;
          if (this.openGrantId) this.openLinkedGrant(this.openGrantId);
        },
        error: () => { this.grants = []; this.total = 0; },
      });
  }

  /** The bell's link names one request; it may sit past the first page. */
  private openLinkedGrant(id: string) {
    this.openGrantId = null;
    this.router.navigate([], { relativeTo: this.route, queryParams: { grant: null }, queryParamsHandling: 'merge', replaceUrl: true });
    const g = this.grants.find((x) => x.id === id);
    if (g) { this.openDetailModal(g); return; }
    this.query(0, { id, limit: '1' }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => { const one = (res.data ?? res).items?.[0]; if (one) { this.openDetailModal(one); this.cdr.markForCheck(); } },
      error: () => {},
    });
  }

  /** Next page, when the table is scrolled to its end. */
  loadMore() {
    if (this.isLoadingMore || this.isLoading || !this.hasMore) return;
    this.isLoadingMore = true;
    this.cdr.markForCheck();
    this.query(this.grants.length)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingMore = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          const d = res.data ?? res;
          const seen = new Set(this.grants.map((g) => g.id));
          this.grants = [...this.grants, ...(d.items ?? []).filter((g: SupportAccessGrant) => !seen.has(g.id))];
          this.total = d.total ?? this.total;
        },
        error: () => {},
      });
  }

  /** Bank-scoped viewer can only decide bank-wide (branchId-null) rows —
   * anything branch-targeted is exclusively that branch manager's call. A
   * branch-scoped viewer only ever sees their own branch's rows to begin
   * with (findForBranch), so every row here is theirs to decide. */
  canDecide(g: SupportAccessGrant): boolean {
    if (!this.hasUpdatePermission) return false;
    return this.isBranchScoped ? true : !g.branchId;
  }

  canRevoke(): boolean {
    return this.hasUpdatePermission;
  }

  openDetailModal(g: SupportAccessGrant) {
    this.selectedGrant = g;
    this.showDetailModal = true;
  }

  /** Approving opens a confirm that spells out what the platform will see. */
  approve(id: string) {
    this.approveTarget = this.grants.find((g) => g.id === id) ?? this.selectedGrant;
    this.approveNote = '';
    this.showDetailModal = false;
    this.showApproveModal = true;
  }

  confirmApprove() {
    const id = this.approveTarget?.id;
    if (!id || this.isDeciding) return;
    this.isDeciding = true;
    this.http.patch<any>(`/support-access/${id}/approve`, { note: this.approveNote.trim() || undefined })
      .pipe(finalize(() => { this.isDeciding = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.showApproveModal = false;
          this.showDetailModal = false;
          this.messageService.add({ severity: 'success', summary: this.translate.instant('SUPPORT_ACCESS.APPROVED_TOAST') });
          this.load();
        },
        error: (err) => {
          this.showApproveModal = false;
          this.messageService.add({ severity: 'error', summary: this.translate.instant('SUPPORT_ACCESS.APPROVE_FAILED'), detail: err?.error?.message });
        },
      });
  }

  openDenyModal(id: string) {
    this.pendingDenyId = id;
    this.denyReason = '';
    this.showDenyModal = true;
    this.showDetailModal = false;
  }

  confirmDeny() {
    if (!this.pendingDenyId) return;
    this.isDeciding = true;
    this.http.patch<any>(`/support-access/${this.pendingDenyId}/deny`, { reason: this.denyReason.trim() || undefined })
      .pipe(finalize(() => { this.isDeciding = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.showDenyModal = false;
          this.pendingDenyId = null;
          this.messageService.add({ severity: 'success', summary: this.translate.instant('SUPPORT_ACCESS.DENIED_TOAST') });
          this.load();
        },
        error: (err) => {
          this.showDenyModal = false;
          this.pendingDenyId = null;
          this.messageService.add({ severity: 'error', summary: this.translate.instant('SUPPORT_ACCESS.DENY_FAILED'), detail: err?.error?.message });
        },
      });
  }

  openRevokeModal(id: string) {
    this.pendingRevokeId = id;
    this.showRevokeModal = true;
    this.showDetailModal = false;
  }

  confirmRevoke() {
    if (!this.pendingRevokeId) return;
    this.isRevoking = true;
    this.http.patch<any>(`/support-access/${this.pendingRevokeId}/revoke`, {})
      .pipe(finalize(() => { this.isRevoking = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.showRevokeModal = false;
          this.pendingRevokeId = null;
          this.messageService.add({ severity: 'success', summary: this.translate.instant('SUPPORT_ACCESS.REVOKED_TOAST') });
          this.load();
        },
        error: (err) => {
          this.showRevokeModal = false;
          this.pendingRevokeId = null;
          this.messageService.add({ severity: 'error', summary: this.translate.instant('SUPPORT_ACCESS.REVOKE_FAILED'), detail: err?.error?.message });
        },
      });
  }
}
