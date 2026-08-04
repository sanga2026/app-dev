import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { PlatformBillingOverview, PlatformBankBillingRow } from '../../../shared/models/bank.model';
import { formatCurrencyExact } from '../../../shared/utils/format.util';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';

/**
 * PLATFORM BILLING OVERVIEW — platform-wide rollup across every bank.
 *
 * Super-Admin/Support only (both the `banks` permission-matrix resource AND
 * an explicit backend isPlatformUser() check — see
 * BanksController.getPlatformBillingOverview()). A tenant's own Bank Admin
 * already sees their own bank's full detail via the Subscription tab
 * (bank-subscription.component.ts) — this page exists purely so a platform
 * owner can see every bank's figures in one place instead of opening banks
 * one at a time, then click through to any row for that bank's full detail.
 */
@Component({
  selector: 'app-billing-overview',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, RecordCountComponent],
  templateUrl: './billing-overview.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BillingOverviewComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef);
  private messageService = inject(MessageService);
  private translate = inject(TranslateService);

  private destroy$ = new Subject<void>();

  public isLoading = false;
  public overview: PlatformBillingOverview | null = null;
  public readonly formatCurrency = formatCurrencyExact;

  public searchQuery = '';

  ngOnInit() {
    this.fetchOverview();
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  fetchOverview() {
    this.isLoading = true;
    this.http.get<any>('/banks/billing-overview')
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => { this.overview = res.data ?? res; },
        error: (err) => {
          this.overview = null;
          this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('BILLING_OVERVIEW.LOAD_FAILED') });
        },
      });
  }

  public get filteredBanks(): PlatformBankBillingRow[] {
    const rows = this.overview?.banks ?? [];
    const q = this.searchQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => r.bankName.toLowerCase().includes(q) || (r.planName ?? '').toLowerCase().includes(q));
  }

  public goToBank(row: PlatformBankBillingRow) {
    this.router.navigate(['/banks', row.bankId], { queryParams: { tab: 'subscription' } });
  }

  public planBadgeClass(code: string | null): string {
    switch (code) {
      case 'SILVER': return 'badge-gray';
      case 'GOLD': return 'badge-amber';
      case 'PLATINUM': return 'badge-purple';
      default: return 'badge-blue';
    }
  }
}
