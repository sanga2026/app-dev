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
import { ActivatedRoute } from '@angular/router';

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
@Component({
  selector: 'app-support-access-queue',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ConfirmModalComponent, LoadingSkeletonComponent, EmptyStateComponent, SupportAccessDetailModalComponent, RecordCountComponent, SearchSelectComponent],
  templateUrl: './support-access-queue.component.html',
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

  public statusFilter = '';
  public readonly statusOptions: SearchSelectOption[] = (
    ['PENDING', 'ACTIVE', 'DENIED', 'EXPIRED', 'REVOKED'] as SupportAccessStatusLabel[]
  ).map((s) => ({ value: s, label: s.charAt(0) + s.slice(1).toLowerCase() }));

  public get filteredGrants(): SupportAccessGrant[] {
    return this.statusFilter ? this.grants.filter((g) => this.statusLabel(g) === this.statusFilter) : this.grants;
  }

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
  private openGrantId: string | null = null;

  private hasUpdatePermission = false;

  ngOnInit() {
    this.hasUpdatePermission = this.authService.hasPermission('support-access', 'update');
    const profile = this.authService.getUserProfile();
    this.isBranchScoped = !!profile?.branchId;
    // A notification links straight to one request.
    this.openGrantId = this.route.snapshot.queryParamMap.get('grant');
    this.load();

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

  load() {
    const profile = this.authService.getUserProfile();
    if (!profile?.bankId) return;
    this.isLoading = true;
    const url = profile.branchId
      ? `/banks/${profile.bankId}/branches/${profile.branchId}/support-access`
      : `/banks/${profile.bankId}/support-access`;
    this.http.get<any>(url)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          this.grants = res.data ?? res ?? [];
          if (this.openGrantId) {
            const g = this.grants.find((x) => x.id === this.openGrantId);
            this.openGrantId = null;
            if (g) this.openDetailModal(g);
          }
        },
        error: () => { this.grants = []; },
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
