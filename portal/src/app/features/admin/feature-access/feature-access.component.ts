import { Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { BankFilterComponent } from '../../../shared/components/ui/bank-filter/bank-filter.component';
import { FeatureAccessService, ControllableFeatureRow } from '../../../shared/services/feature-access.service';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';

/**
 * PLATFORM FEATURE ACCESS — admin page.
 *
 * Platform-Owner-only (see FeatureAccessController). Lets the platform switch
 * a curated set of non-core features (Chat, Notifications, Custom Fields —
 * see CONTROLLABLE_FEATURES on the backend for why only these three, and
 * why loans/accounting/customers/etc. are deliberately never here) off for
 * one specific bank without affecting anyone else — e.g. trimming a
 * budget/Legacy-Fixed-plan tenant's footprint down to match what they're
 * actually paying for. An excluded bank's own branches inherit the
 * exclusion automatically (they share the same bankId), no separate
 * branch-level control needed.
 */
@Component({
  selector: 'app-feature-access',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, RouterModule, LoadingSkeletonComponent, BankFilterComponent, ButtonComponent],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './feature-access.component.html',
})
export class FeatureAccessComponent implements OnInit, OnDestroy {
  private featureAccessService = inject(FeatureAccessService);
  private msg = inject(MessageService);
  private translate = inject(TranslateService);
  readonly cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();

  features = signal<ControllableFeatureRow[]>([]);
  loading = signal(true);

  // Keyed by featureKey — the bank currently picked in that feature's
  // bank-filter, pending the "Exclude" button click.
  public pendingBankId: Record<string, string | null> = {};
  public isSaving: Record<string, boolean> = {};

  ngOnInit() { this.load(); }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  load() {
    this.loading.set(true);
    this.featureAccessService.listAll()
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading.set(false); this.cdr.detectChanges(); }))
      .subscribe({ next: (data) => this.features.set(data) });
  }

  onPickBank(featureKey: string, bankId: string | null) {
    this.pendingBankId[featureKey] = bankId;
    this.cdr.markForCheck();
  }

  excludeBank(feature: ControllableFeatureRow) {
    const bankId = this.pendingBankId[feature.key];
    if (!bankId) return;
    this.isSaving[feature.key] = true;
    this.cdr.markForCheck();
    this.featureAccessService.exclude(feature.key, bankId)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSaving[feature.key] = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.pendingBankId[feature.key] = null;
          this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: this.translate.instant('FEATURE_ACCESS.EXCLUDED_TOAST') });
          this.load();
        },
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') }),
      });
  }

  includeBank(feature: ControllableFeatureRow, bank: { bankId: string; bankName: string }) {
    this.featureAccessService.include(feature.key, bank.bankId)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: this.translate.instant('FEATURE_ACCESS.INCLUDED_TOAST', { name: bank.bankName }) });
          this.load();
        },
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') }),
      });
  }
}
