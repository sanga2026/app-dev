import { CustomFieldsPanelComponent } from '../../../../shared/components/custom-fields/custom-fields-panel/custom-fields-panel.component';
import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { ToastModule } from 'primeng/toast';
import { UserGeneralComponent } from './tabs/user-general/user-general.component';
import { HasPermissionDirective } from '../../../../shared/directives/has-permission.directive';
import { BackButtonComponent } from '../../../../shared/components/ui/back-button/back-button.component';
import { CopyButtonComponent } from '../../../../shared/components/ui/copy-button/copy-button.component';
import { AuthService } from '../../../auth/auth.service';
import { roleTypeLabel } from '../../../../shared/utils/role-type-label.util';
import { ButtonComponent } from '../../../../shared/components/ui/button/button.component';
import { ChangeHistoryModalComponent } from '../../../../shared/components/modals/change-history-modal/change-history-modal.component';
import { canManageUser } from '../../../../shared/utils/can-manage-user.util';

@Component({
  selector: 'app-user-detail',
  standalone: true,
  imports: [CommonModule, TranslateModule, UserGeneralComponent, CustomFieldsPanelComponent, ToastModule, HasPermissionDirective, BackButtonComponent, CopyButtonComponent, ButtonComponent, ChangeHistoryModalComponent],
  templateUrl: './user-detail.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserDetailComponent implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private http = inject(HttpClient);
  private messageService = inject(MessageService);
  private cdr = inject(ChangeDetectorRef);
  private authService = inject(AuthService);
  /** Staff with users:update can fill in a user's custom fields. */
  get canEditUserFields(): boolean { return this.authService.hasPermission('users', 'update') && this.canManageTarget; }
  /** Branch staff see every user of their bank, but change only their own
   *  branch's users (branch manager only); everyone else is view-only. */
  get canManageTarget(): boolean { return canManageUser(this.authService.getUserProfile(), this.user); }
  private translate = inject(TranslateService);
  private destroy$ = new Subject<void>();

  readonly roleTypeLabel = roleTypeLabel;

  public bankId!: string;
  public branchId!: string;
  public userId!: string;
  public branchName = 'Branch Details';
  public user: any = null;
  public isLoading: boolean = true;
  public activeTab: string = 'general';
  public currentLayout: string = 'compact';
  public showChangeHistory = false;

  /** Already-translated field-key → label map for the shared change-history
   * modal — see that component's own doc comment on why it stays
   * caller-supplied rather than hardcoded there. */
  public get changeHistoryFieldLabels(): Record<string, string> {
    const keys = ['firstName', 'middleName', 'lastName', 'email', 'phoneNumber', 'roleId', 'roleType', 'reportsToUserId', 'branchId', 'isActive'];
    const map: Record<string, string> = {};
    for (const k of keys) {
      const key = 'USER_DETAIL.CHANGE_LOG.FIELDS.' + k;
      const translated = this.translate.instant(key);
      if (translated !== key) map[k] = translated;
    }
    return map;
  }
  // A branch-scoped viewer (their own profile has a branchId) has no business
  // browsing the platform Banks/Bank-Details hierarchy — even if the user
  // record being viewed happens to carry a bankId, don't expose those crumbs.
  public viewerIsBranchScoped = false;
  // True only when the URL itself carried a bankId (arrived via Bank/Branch
  // Detail). `bankId` alone isn't safe for this — it also gets back-filled
  // from the fetched record when navigation came from the global /users list,
  // which would otherwise make the breadcrumb lie about where the viewer came from.
  public arrivedViaBankRoute = false;

  public readonly userTabs = [
    { id: 'general', label: 'USER_DETAIL.TABS.PROFILE_ACCESS', icon: 'pi-user' }
  ];

  ngOnInit() {
    this.branchName = this.translate.instant('USER_DETAIL.DEFAULT_BRANCH_NAME');
    this.viewerIsBranchScoped = !!this.authService.getUserProfile()?.branchId;

    // 🚀 BULLETPROOF ROUTE PARAMETER EXTRACTOR
    // This scans the entire URL tree so it never misses a nested parameter!
    let currentRoute: any = this.route.root;
    let params: any = {};
    while (currentRoute) {
      if (currentRoute.snapshot.params) {
         params = { ...params, ...currentRoute.snapshot.params };
      }
      currentRoute = currentRoute.firstChild;
    }

    this.bankId = params['bankId'] || '';
    this.arrivedViaBankRoute = !!this.bankId;
    this.branchId = params['branchId'] || '';
    this.userId = params['userId'] || '';

    if (this.userId) {
      this.fetchUserDetails();
    } else {
      this.isLoading = false;
    }

    // 🚀 ONLY Fetch Branch Name if we are in a branch context!
    if (this.branchId) {
      this.fetchBranchName();
    }
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  public fetchUserDetails() {
    this.isLoading = true;

    // Use bank-scoped endpoint when bankId is available, global endpoint otherwise
    const url = this.bankId
      ? `/banks/${this.bankId}/users/${this.userId}`
      : `/users/${this.userId}`;

    this.http.get<any>(url)
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => { this.isLoading = false; this.cdr.detectChanges(); })
      )
      .subscribe({
        next: (res) => {
          this.user = res.data ? res.data : res;
          // Fill bankId from the user data if not already set (e.g. navigated from /users/:id)
          if (!this.bankId && this.user?.bankId) {
            this.bankId = this.user.bankId;
          }
          this.cdr.detectChanges();
        },
        error: (err) => {
          this.messageService.add({ severity: 'error', summary: this.translate.instant('USER_DETAIL.TOASTS.SYNC_ERROR'), detail: err?.error?.message || this.translate.instant('USER_DETAIL.TOASTS.LOAD_FAILED') });
          // Navigate back to wherever this viewer actually came from/can reach —
          // a branch-scoped viewer should never be redirected into Bank Details.
          if (this.bankId && !this.viewerIsBranchScoped) {
            this.router.navigate(['/banks', this.bankId]);
          } else {
            this.router.navigate(['/users']);
          }
        },
      });
  }

  // 🚀 FETCH THE BRANCH NAME FOR THE BREADCRUMB
  public fetchBranchName() {
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          this.branchName = res.data?.name || res?.name || this.translate.instant('USER_DETAIL.DEFAULT_BRANCH_NAME');
          this.cdr.markForCheck();
        }
      });
  }

  public setTab(tab: string) {
    this.activeTab = tab;
    this.cdr.markForCheck();
  }
}
