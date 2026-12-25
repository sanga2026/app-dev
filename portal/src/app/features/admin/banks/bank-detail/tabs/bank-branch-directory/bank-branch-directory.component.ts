import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { debounceTime, distinctUntilChanged, finalize, takeUntil } from 'rxjs/operators';
import { InfiniteScrollDirective } from '../../../../../../shared/directives/infinite-scroll.directive';
import { RecordCountComponent } from '../../../../../../shared/components/ui/record-count/record-count.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../../../../shared/components/ui/search-select/search-select.component';

interface DirectoryRow {
  id: string;
  branchCode: string;
  name: string;
  branchType: string | null;
  city: string | null;
  state: string | null;
  isActive: boolean;
  activatedAt: string | null;
  suspendedForNonPaymentAt: string | null;
  createdAt: string;
  managerName: string | null;
  staffCount: number;
}

/**
 * Platform view of a bank's branches: read-only, no customer or money data.
 * Opening a branch's own records still needs the bank's support approval.
 */
@Component({
  selector: 'app-bank-branch-directory',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, InfiniteScrollDirective, RecordCountComponent, SearchSelectComponent],
  templateUrl: './bank-branch-directory.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BankBranchDirectoryComponent implements OnInit, OnDestroy {
  @Input() bankId!: string;

  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private translate = inject(TranslateService);
  private destroy$ = new Subject<void>();
  private search$ = new Subject<string>();

  public rows: DirectoryRow[] = [];
  public total = 0;
  public loading = false;
  public hasMore = true;
  public failed = false;
  public search = '';
  public state = '';
  public counts: Record<string, number> | null = null;
  private readonly limit = 20;

  public readonly stateOptions = [
    { value: '', label: 'COMMON.FILTERS.ALL' },
    { value: 'ACTIVE', label: 'BRANCH_DETAIL.HEADER.STATE_ACTIVE' },
    { value: 'SUSPENDED', label: 'BRANCH_DETAIL.HEADER.STATE_SUSPENDED' },
    { value: 'PENDING', label: 'BRANCH_DETAIL.HEADER.STATE_PENDING' },
  ];
  public get stateSelectOptions(): SearchSelectOption[] {
    return this.stateOptions.map((o) => ({ value: o.value, label: this.translate.instant(o.label) }));
  }
  public readonly countCards = [
    { key: 'all', value: '', label: 'BANK_DETAIL.BRANCHES.COUNTS.ALL', icon: 'pi-sitemap', tone: 'bg-primary-50 text-primary-600 dark:bg-primary-900/30 dark:text-primary-300' },
    { key: 'active', value: 'ACTIVE', label: 'BANK_DETAIL.BRANCHES.COUNTS.ACTIVE', icon: 'pi-check-circle', tone: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-300' },
    { key: 'suspended', value: 'SUSPENDED', label: 'BANK_DETAIL.BRANCHES.COUNTS.SUSPENDED', icon: 'pi-pause-circle', tone: 'bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-300' },
    { key: 'pending', value: 'PENDING', label: 'BANK_DETAIL.BRANCHES.COUNTS.PENDING', icon: 'pi-hourglass', tone: 'bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-300' },
  ];

  ngOnInit() {
    this.search$.pipe(debounceTime(400), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe((q) => { this.search = q; this.load(false); });
    this.load(false);
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  public onSearch(e: Event) { this.search$.next((e.target as HTMLInputElement).value.trim()); }
  public setState(v: string) { this.state = v; this.load(false); }
  public applyCard(v: string) { this.search = ''; this.setState(v); }
  public isCardOn(v: string) { return !this.search && this.state === v; }
  public hasFilters() { return !!this.search || !!this.state; }
  public clearFilters() { this.search = ''; this.state = ''; this.load(false); }

  public stateOf(r: DirectoryRow): 'ACTIVE' | 'SUSPENDED' | 'PENDING' {
    if (!r.activatedAt) return 'PENDING';
    return r.isActive ? 'ACTIVE' : 'SUSPENDED';
  }

  public load(more: boolean) {
    if (this.loading || (more && !this.hasMore)) return;
    if (!more) { this.rows = []; this.hasMore = true; }
    this.loading = true;
    this.failed = false;
    let params = new HttpParams().set('limit', this.limit).set('offset', this.rows.length);
    if (this.search) params = params.set('search', this.search);
    if (this.state) params = params.set('state', this.state);
    this.http.get<any>(`/banks/${this.bankId}/branches/directory`, { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          const data: DirectoryRow[] = res?.data ?? [];
          this.rows = [...this.rows, ...data];
          this.total = res?.total ?? this.rows.length;
          this.hasMore = this.rows.length < this.total;
          if (res?.counts) this.counts = res.counts;
        },
        error: () => { this.failed = true; this.hasMore = false; },
      });
  }
}
