import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject, takeUntil, finalize, debounceTime } from 'rxjs';

import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { EmptyStateComponent } from '../../../shared/components/ui/empty-state/empty-state.component';
import { SupportAccessDetailModalComponent } from '../../../shared/components/support-access/support-access-detail-modal.component';
import { RequestSupportAccessComponent } from '../request-support-access/request-support-access.component';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import { RealtimeService } from '../../../core/services/realtime.service';
import { SupportAccessGrant, SupportAccessStatusLabel, grantStatusLabel, grantActorName, isGrantActive, areaKey } from '../../../shared/components/support-access/support-access.types';
import { SupportViewService } from '../../../core/support-view/support-view.service';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';

/**
 * The platform's own request history, across every bank/branch it has ever
 * opened a break-glass request against — a requester never decides their own
 * request (create:true/update:false in the seed matrix), so this page's only
 * action is Revoke on something currently active; approve/deny only ever
 * happen from the bank/branch-side queue. "New Request" opens
 * RequestSupportAccessComponent as a modal (matching the app's standard
 * modal pattern), not a separate routed page.
 */
@Component({
  selector: 'app-my-support-access-requests',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ButtonComponent, ConfirmModalComponent, LoadingSkeletonComponent, EmptyStateComponent, SupportAccessDetailModalComponent, RequestSupportAccessComponent, RecordCountComponent, SearchSelectComponent, InfiniteScrollDirective],
  templateUrl: './my-support-access-requests.component.html',
  host: { class: 'block h-full' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MySupportAccessRequestsComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private messageService = inject(MessageService);
  private translate = inject(TranslateService);
  private realtimeService = inject(RealtimeService);
  private supportView = inject(SupportViewService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  public openingId: string | null = null;
  /** Why support view ended by itself (shown once). */
  public endedNote: 'ENDED' | 'EXPIRED' | null = null;
  readonly isActive = isGrantActive;
  readonly areaKey = areaKey;
  private destroy$ = new Subject<void>();

  public isLoading = false;
  public grants: SupportAccessGrant[] = [];

  readonly statusLabel = grantStatusLabel;
  readonly actorName = grantActorName;

  // Client-side status filter — findMineHistory() already caps at 100 rows
  // for one platform user's own request history, so no server round-trip
  // is needed just to narrow by status.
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
    const keys = MySupportAccessRequestsComponent.STATUSES.map((s) => 'SUPPORT_ACCESS.STATUS_' + s);
    this.translate.stream(keys).pipe(takeUntil(this.destroy$)).subscribe((t: Record<string, string>) => {
      this.statusOptions = MySupportAccessRequestsComponent.STATUSES.map((s) => ({ value: s, label: t['SUPPORT_ACCESS.STATUS_' + s] }));
      this.cdr.markForCheck();
    });
  }

  public get filteredGrants(): SupportAccessGrant[] { return this.grants; }

  public showDetailModal = false;
  public selectedGrant: SupportAccessGrant | null = null;

  public showRequestModal = false;

  public showRevokeModal = false;
  public isRevoking = false;
  private pendingRevokeId: string | null = null;

  ngOnInit() {
    this.watchStatusLabels();
    this.endedNote = this.supportView.takeEndedNote();
    this.load();
    // A bell message links straight to one request (?grant=<id>) — also when
    // this page is already open.
    this.route.queryParamMap.pipe(takeUntil(this.destroy$)).subscribe((m) => {
      const id = m.get('grant');
      if (id) this.openLinkedGrant(id);
    });
    // Any support-access change anywhere (a bank/branch admin approving,
    // denying, or the grant simply expiring) is live-pushed here — see
    // SupportAccessService.broadcastGrantChange()'s direct-to-requester
    // emit, since this page spans every bank/branch the platform user has
    // ever requested against, not just one. debounceTime collapses a burst
    // (e.g. create() firing both the decider broadcast and this requester's
    // own emit almost simultaneously) into a single re-fetch.
    this.realtimeService.onResource('support-access')
      .pipe(debounceTime(300), takeUntil(this.destroy$))
      .subscribe(() => this.load());
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private query(offset: number, extra: Record<string, string> = {}) {
    const params: Record<string, string> = { limit: String(this.pageSize), offset: String(offset), ...extra };
    if (this.statusFilter && !extra['id']) params['status'] = this.statusFilter;
    return this.http.get<any>('/support-access/mine/history', { params });
  }

  /** First page again (filter change, refresh, live update). */
  load() {
    this.isLoading = true;
    this.cdr.markForCheck();
    this.query(0)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => { const d = res.data ?? res; this.grants = d.items ?? []; this.total = d.total ?? this.grants.length; },
        error: () => { this.grants = []; this.total = 0; },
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

  /** Open the bank's own screens under this approved request. */
  async openBank(id: string, ev?: Event) {
    ev?.stopPropagation();
    if (this.openingId) return;
    this.openingId = id;
    this.cdr.markForCheck();
    try {
      await this.supportView.enter(id);
    } catch (err: any) {
      this.openingId = null;
      this.messageService.add({ severity: 'error', summary: this.translate.instant('SUPPORT_VIEW.OPEN_FAILED'), detail: err?.error?.message });
      this.load();
      this.cdr.markForCheck();
    }
  }

  openNewRequestModal() {
    this.showRequestModal = true;
  }

  openDetailModal(g: SupportAccessGrant) {
    this.selectedGrant = g;
    this.showDetailModal = true;
    this.cdr.markForCheck();
  }

  /** Opens the request a bell message names, even past the loaded page, then
   * drops ?grant= so a reload or the same bell click opens it again cleanly. */
  private openLinkedGrant(id: string) {
    this.router.navigate([], { relativeTo: this.route, queryParams: { grant: null }, queryParamsHandling: 'merge', replaceUrl: true });
    const g = this.grants.find((x) => x.id === id);
    if (g) { this.openDetailModal(g); return; }
    this.query(0, { id, limit: '1' }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => {
        const one = (res.data ?? res).items?.[0];
        if (one) this.openDetailModal(one);
        else this.messageService.add({ severity: 'warn', summary: this.translate.instant('SUPPORT_ACCESS.LINK_NOT_FOUND') });
      },
      error: () => {},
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
