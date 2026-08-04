import { Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { BankFilterComponent } from '../../../shared/components/ui/bank-filter/bank-filter.component';
import { FeatureAccessService, ControllableFeatureRow } from '../../../shared/services/feature-access.service';

/**
 * PLATFORM FEATURE ACCESS — admin page.
 *
 * Super-Admin-only (see FeatureAccessController). Lets the platform switch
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
  imports: [CommonModule, FormsModule, TranslateModule, LoadingSkeletonComponent, BankFilterComponent],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
<div class="max-w-[1400px] mx-auto space-y-5 animate-fade-in-up">

  <div>
    <h1 class="text-xl font-bold text-slate-900 dark:text-white">{{ 'FEATURE_ACCESS.TITLE' | translate }}</h1>
    <p class="text-sm text-slate-400 mt-0.5">{{ 'FEATURE_ACCESS.SUBTITLE' | translate }}</p>
  </div>

  <app-loading-skeleton *ngIf="loading()" [lines]="6"></app-loading-skeleton>

  <div *ngIf="!loading()" class="space-y-5">
    <div *ngFor="let feature of features()" class="card p-5">
      <div class="flex items-start justify-between gap-4 mb-4">
        <div>
          <h3 class="text-base font-bold text-slate-900 dark:text-white">{{ feature.labelKey | translate }}</h3>
          <p class="text-xs text-slate-400 mt-0.5">{{ feature.descriptionKey | translate }}</p>
        </div>
        <span class="text-[10px] font-bold uppercase tracking-widest px-2 py-1 rounded-lg shrink-0"
              [class.bg-slate-100]="!feature.excludedBanks.length" [class.text-slate-400]="!feature.excludedBanks.length"
              [class.dark:bg-slate-800]="!feature.excludedBanks.length"
              [class.bg-amber-50]="feature.excludedBanks.length" [class.text-amber-600]="feature.excludedBanks.length"
              [class.dark:bg-amber-900/20]="feature.excludedBanks.length" [class.dark:text-amber-400]="feature.excludedBanks.length">
          {{ (feature.excludedBanks.length ? 'FEATURE_ACCESS.N_EXCLUDED' : 'FEATURE_ACCESS.NONE_EXCLUDED') | translate:{ count: feature.excludedBanks.length } }}
        </span>
      </div>

      <div class="flex items-center gap-2 mb-4">
        <app-bank-filter
          [selectedBankId]="pendingBankId[feature.key] ?? null"
          (selectedBankIdChange)="onPickBank(feature.key, $event)"
          [placeholder]="'FEATURE_ACCESS.PICK_BANK_PLACEHOLDER' | translate">
        </app-bank-filter>
        <button type="button" class="btn-primary px-3 py-2 text-xs gap-1.5" [disabled]="!pendingBankId[feature.key] || isSaving[feature.key]"
                (click)="excludeBank(feature)">
          <i class="pi text-xs" [class.pi-ban]="!isSaving[feature.key]" [class.pi-spin]="isSaving[feature.key]" [class.pi-spinner]="isSaving[feature.key]"></i>
          {{ 'FEATURE_ACCESS.EXCLUDE_BTN' | translate }}
        </button>
      </div>

      <div *ngIf="!feature.excludedBanks.length" class="text-xs text-slate-400 italic">
        {{ 'FEATURE_ACCESS.ALL_TENANTS_HAVE_IT' | translate }}
      </div>

      <div *ngIf="feature.excludedBanks.length" class="flex flex-wrap gap-2">
        <span *ngFor="let b of feature.excludedBanks"
              class="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-full text-xs font-semibold
                     bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
          {{ b.bankName }}
          <button type="button" (click)="includeBank(feature, b)" [title]="'FEATURE_ACCESS.RE_INCLUDE' | translate"
                  class="w-5 h-5 rounded-full flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-red-500">
            <i class="pi pi-times text-[10px]"></i>
          </button>
        </span>
      </div>
    </div>
  </div>
</div>
  `,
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
