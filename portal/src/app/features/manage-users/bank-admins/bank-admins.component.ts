import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { debounceTime, finalize, takeUntil } from 'rxjs/operators';
import { AuthService } from '../../auth/auth.service';
import { DeploymentService } from '../../../core/services/deployment.service';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import { CopyButtonComponent } from '../../../shared/components/ui/copy-button/copy-button.component';

export interface BankAdminRow {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  username: string;
  phoneNumber: string | null;
  isActive: boolean;
  isLocked: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  bankId: string;
  bankName: string;
  hostingModel: 'CLOUD' | 'ON_PREMISE';
  deploymentStatus: string;
  bankActive: boolean;
  loginHere: boolean;
}

type AdminState = 'ACTIVE' | 'PENDING' | 'LOCKED' | 'OFF' | 'CONTACT';
type PendingAction = { kind: 'welcome' | 'reset'; row: BankAdminRow } | null;

/**
 * Platform → Users → Bank admins: the admin we created for every bank at
 * onboarding. Shows whether they have signed in, and lets the platform team
 * resend the welcome email or reset the password. On the cloud a new
 * password is always emailed; on an office server it can be shown on screen.
 */
@Component({
  selector: 'app-bank-admins',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TranslateModule, InfiniteScrollDirective, LoadingSkeletonComponent,
    ConfirmModalComponent, SearchSelectComponent, CopyButtonComponent],
  templateUrl: './bank-admins.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BankAdminsComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private toast = inject(MessageService);
  private translate = inject(TranslateService);
  private auth = inject(AuthService);
  private deployment = inject(DeploymentService);
  private settings = inject(GlobalSettingsService);
  private destroy$ = new Subject<void>();
  private search$ = new Subject<string>();

  readonly onOfficeServer = this.deployment.isOnPremise();
  readonly canAct = this.auth.hasPermission('banks', 'viewAdmin') || this.auth.hasPermission('banks', 'update');
  readonly limit = this.settings.getDefaultPageSize();

  rows: BankAdminRow[] = [];
  total = 0;
  loading = false;
  hasMore = false;

  search = '';
  hosting = '';
  state = '';

  pending: PendingAction = null;
  busy = false;
  shownPassword: { username: string; temporaryPassword: string; bankName: string } | null = null;

  get hostingOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('BANKS.HOSTING.ALL') },
      { value: 'CLOUD', label: this.translate.instant('BANKS.HOSTING.CLOUD') },
      { value: 'ON_PREMISE', label: this.translate.instant('BANKS.HOSTING.ON_PREMISE') },
    ];
  }

  get stateOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('BANK_ADMINS.STATE_ALL') },
      { value: 'active', label: this.translate.instant('BANK_ADMINS.STATE.ACTIVE') },
      { value: 'pending', label: this.translate.instant('BANK_ADMINS.STATE.PENDING') },
      { value: 'off', label: this.translate.instant('BANK_ADMINS.STATE.OFF') },
    ];
  }

  ngOnInit() {
    this.search$.pipe(debounceTime(300), takeUntil(this.destroy$)).subscribe(() => this.load());
    this.load();
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  onSearch(v: string) {
    this.search = v;
    this.search$.next(v);
  }

  setHosting(v: string) { this.hosting = v; this.load(); }
  setState(v: string) { this.state = v; this.load(); }

  load(more = false) {
    if (more && (!this.hasMore || this.loading)) return;
    this.loading = true;
    let params = new HttpParams().set('limit', this.limit).set('offset', more ? this.rows.length : 0);
    if (this.search.trim()) params = params.set('search', this.search.trim());
    if (this.hosting) params = params.set('hostingModel', this.hosting);
    if (this.state) params = params.set('state', this.state);
    this.http.get<any>('/platform/bank-admins', { params })
      .pipe(finalize(() => { this.loading = false; this.cdr.markForCheck(); }), takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          const data: BankAdminRow[] = res?.data ?? [];
          this.rows = more ? [...this.rows, ...data] : data;
          this.total = res?.meta?.total ?? this.rows.length;
          this.hasMore = !!res?.meta?.hasMore;
        },
        error: (err) => {
          this.rows = more ? this.rows : [];
          this.toast.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message });
        },
      });
  }

  stateOf(r: BankAdminRow): AdminState {
    if (!r.loginHere && !this.onOfficeServer) return 'CONTACT';
    if (!r.isActive) return 'OFF';
    if (r.isLocked) return 'LOCKED';
    return r.lastLoginAt ? 'ACTIVE' : 'PENDING';
  }

  stateClass(s: AdminState): string {
    return { ACTIVE: 'badge-green', PENDING: 'badge-amber', LOCKED: 'badge-red', OFF: 'badge-gray', CONTACT: 'badge-blue' }[s];
  }

  /** Office-server customers' admins live on their own server, not here. */
  canManage(r: BankAdminRow): boolean {
    return this.canAct && (r.loginHere || this.onOfficeServer);
  }

  ask(kind: 'welcome' | 'reset', row: BankAdminRow) {
    this.pending = { kind, row };
  }

  confirm(deliver: 'email' | 'screen' = 'email') {
    const p = this.pending;
    if (!p) return;
    this.busy = true;
    const url = p.kind === 'welcome'
      ? `/banks/${p.row.bankId}/primary-admin/resend-welcome`
      : `/banks/${p.row.bankId}/primary-admin/reset-password`;
    const body = p.kind === 'reset' ? { deliver } : {};
    this.http.post<any>(url, body)
      .pipe(finalize(() => { this.busy = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          this.pending = null;
          if (res?.data?.temporaryPassword) {
            this.shownPassword = { username: res.data.username, temporaryPassword: res.data.temporaryPassword, bankName: p.row.bankName };
          }
          this.toast.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: res?.message });
          this.load();
        },
        error: (err) => this.toast.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message }),
      });
  }
}
