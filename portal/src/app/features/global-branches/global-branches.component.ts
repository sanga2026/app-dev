import {
  Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute, RouterModule } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { RealtimeService } from '../../core/services/realtime.service';
import { GlobalSettingsService } from '../../core/services/global-settings.service';
import { readListFilters, writeListFilters } from '../../core/utils/list-filter-sync.util';
import { HasPermissionDirective } from '../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../shared/directives/infinite-scroll.directive';
import { LoadingSkeletonComponent } from '../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { BranchOnboardModalComponent } from '../../shared/components/modals/branch-onboard-modal/branch-onboard-modal.component';
import { BankFilterComponent } from '../../shared/components/ui/bank-filter/bank-filter.component';
import { RecordCountComponent } from '../../shared/components/ui/record-count/record-count.component';
import { SearchSelectComponent, SearchSelectOption } from '../../shared/components/ui/search-select/search-select.component';
import { ButtonComponent } from '../../shared/components/ui/button/button.component';

/**
 * Cross-bank Branches view — backs the "Branches" sidebar item for platform
 * (Platform Owner, sees every bank's branches, filterable down to one) and bank
 * (Bank Admin, always scoped to their own bank) viewers. Branch-scoped users
 * never reach this — they already have exactly one branch, which they manage
 * from Branch Home instead; the backend refuses a branch-scoped caller here too.
 *
 * Creation reuses the existing BranchOnboardModalComponent (same one used from
 * a bank's own Branches tab) — it's bank-scoped by design (manager search,
 * role list and the POST itself all hang off a single bankId), so a platform
 * viewer picks the target bank first, then the modal opens exactly as it
 * would from within that bank's own detail page.
 */
@Component({
  selector: 'app-global-branches',
  standalone: true,
  imports: [
    CommonModule, FormsModule, TranslateModule, RouterModule, HasPermissionDirective, InfiniteScrollDirective,
    LoadingSkeletonComponent, BranchOnboardModalComponent, BankFilterComponent, RecordCountComponent, SearchSelectComponent,
    ButtonComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './global-branches.component.html',
})
export class GlobalBranchesComponent implements OnInit, OnDestroy {
  private authService = inject(AuthService);
  private http = inject(HttpClient);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private translate = inject(TranslateService);
  private globalSettings = inject(GlobalSettingsService);
  private realtimeService = inject(RealtimeService);
  readonly cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();
  private searchSubject = new Subject<string>();

  isPlatformViewer = false;
  myBankName = '';
  banks: any[] = [];
  selectedBankId: string | null = null;

  showCreateBankPicker = false;
  showBranchModal = false;
  createBankId: string = '';
  get bankPickerOptions(): SearchSelectOption[] {
    return this.banks.map((b) => ({ value: b.id, label: b.name }));
  }

  statusFilter = '';
  readonly statusFilters = [{ label: 'COMMON.FILTERS.ALL', value: '' }, { label: 'COMMON.ACTIVE', value: 'true' }, { label: 'COMMON.INACTIVE', value: 'false' }];

  /** Same 3-state read BranchDetailComponent's own activationState getter
   * uses — a plain isActive-only badge here couldn't distinguish "never
   * activated yet" from "deliberately suspended", which was the actual
   * gap a Bank Admin ran into (an Inactive branch with no visible way to
   * activate it, since a plain toggle can't activate a never-deployed
   * branch — only BranchesService.deploy() can, after its checklist
   * passes). Clicking through to the branch's own detail page (this list's
   * existing row-click) is still what surfaces the checklist itself. */
  branchState(b: any): 'PENDING' | 'ACTIVE' | 'SUSPENDED' {
    if (!b?.activatedAt) return 'PENDING';
    return b.isActive ? 'ACTIVE' : 'SUSPENDED';
  }

  get statusSelectOptions(): SearchSelectOption[] {
    return this.statusFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }

  state = { data: [] as any[], limit: this.globalSettings.getDefaultPageSize(), offset: 0, hasMore: true, isLoading: false, searchQuery: '', total: 0 };

  subtitleText(): string {
    if (this.isPlatformViewer) return this.translate.instant('GLOBAL_BRANCHES.SUBTITLE_PLATFORM');
    return this.translate.instant('GLOBAL_BRANCHES.SUBTITLE_BANK', { bank: this.myBankName || this.translate.instant('GLOBAL_CUSTOMERS.YOUR_BANK_FALLBACK') });
  }

  ngOnInit() {
    const profile = this.authService.getUserProfile();
    this.isPlatformViewer = !profile?.bankId;

    // Restore filters from the URL — survives a detail-page-and-back trip
    // (BackButtonComponent's Location.back() lands on this exact URL) and a
    // hard refresh (they're literally part of the current URL already).
    const qp = readListFilters(this.route);
    if (qp['search']) this.state.searchQuery = qp['search'];
    if (qp['bankId']) this.selectedBankId = qp['bankId'];
    if (qp['status']) this.statusFilter = qp['status'];

    this.searchSubject.pipe(takeUntil(this.destroy$), debounceTime(400), distinctUntilChanged()).subscribe((q) => {
      this.state.searchQuery = q;
      this.persistFilters();
      this.fetch(false);
    });

    if (this.isPlatformViewer) this.loadBanks();
    this.fetch(false);

    this.realtimeService.onResource('branches')
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (!this.selectedBankId || !event.bankId || event.bankId === this.selectedBankId) this.fetch(false);
      });
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  private persistFilters() {
    writeListFilters(this.router, this.route, {
      search: this.state.searchQuery,
      bankId: this.selectedBankId,
      status: this.statusFilter,
    });
  }

  private loadBanks() {
    this.http.get<any>('/banks?limit=100&offset=0')
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (r) => { this.banks = r.data ?? r ?? []; this.cdr.markForCheck(); } });
  }

  onSearch(event: Event) { this.searchSubject.next((event.target as HTMLInputElement).value); }
  onBankFilterChange(bankId: string | null) { this.selectedBankId = bankId; this.persistFilters(); this.fetch(false); }
  setStatusFilter(v: string) { this.statusFilter = v; this.persistFilters(); this.fetch(false); }

  hasActiveFilters(): boolean {
    return !!this.state.searchQuery || !!this.selectedBankId || !!this.statusFilter;
  }

  clearFilters() {
    this.state.searchQuery = '';
    this.selectedBankId = null;
    this.statusFilter = '';
    this.persistFilters();
    this.fetch(false);
  }

  fetch(isLoadMore: boolean) {
    if (this.state.isLoading || (isLoadMore && !this.state.hasMore)) return;

    if (!isLoadMore) {
      this.state.offset = 0;
      this.state.data = [];
      this.state.hasMore = true;
    }

    this.state.isLoading = true;
    this.cdr.markForCheck();

    let params = new HttpParams().set('limit', this.state.limit.toString()).set('offset', this.state.offset.toString());
    if (this.state.searchQuery) params = params.set('search', this.state.searchQuery);
    if (this.selectedBankId) params = params.set('bankId', this.selectedBankId);
    if (this.statusFilter) params = params.set('isActive', this.statusFilter);

    this.http.get<any>('/branches', { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.state.isLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const data = r.data ?? r ?? [];
          this.state.data = [...this.state.data, ...data];
          this.state.offset += data.length;
          this.state.total = r.total ?? this.state.data.length;
          this.state.hasMore = data.length === this.state.limit && this.state.offset < (r.total ?? 0);
          if (!this.isPlatformViewer && data[0]?.bank?.name) this.myBankName = data[0].bank.name;
          this.cdr.detectChanges();
        },
        error: () => this.cdr.detectChanges(),
      });
  }

  onCreateClick() {
    const profile = this.authService.getUserProfile();
    if (!this.isPlatformViewer && profile?.bankId) {
      // Bank-scoped admin has exactly one bank — no picker needed.
      this.createBankId = profile.bankId;
      this.showBranchModal = true;
      this.cdr.markForCheck();
      return;
    }
    // Platform viewer: choose which bank this branch belongs to first.
    this.createBankId = '';
    this.showCreateBankPicker = true;
    this.cdr.markForCheck();
  }

  confirmCreateBank() {
    if (!this.createBankId) return;
    this.showCreateBankPicker = false;
    this.showBranchModal = true;
    this.cdr.markForCheck();
  }

  handleBranchCreated(_branch: any) {
    this.createBankId = '';
    this.fetch(false);
  }

  navigate(b: any) {
    // Keeps the sidebar on "Branches" instead of jumping to "Banks" — the
    // target route only lives under /banks/... for routing reasons.
    this.router.navigate(['/banks', b.bankId, 'branches', b.id], { queryParams: { from: '/branches' } });
  }

  bankLink(b: any): any[] | null {
    return b.bankId ? ['/banks', b.bankId] : null;
  }
}
