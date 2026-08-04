import { Component, OnInit, OnDestroy, Input, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { DialogModule } from 'primeng/dialog';
import { HasPermissionDirective } from '../../../../../../shared/directives/has-permission.directive';
import { RealtimeService } from '../../../../../../core/services/realtime.service';

@Component({
  selector: 'app-branch-loan-approvals',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, DialogModule, HasPermissionDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
<div class="space-y-5">

  <div class="flex items-start justify-between gap-4">
    <div>
      <h3 class="font-bold text-slate-900 dark:text-white">{{ 'BRANCH_DETAIL.LOAN_APPROVALS.TITLE' | translate }}</h3>
      <p class="text-xs text-slate-400 mt-1 max-w-xl">
        {{ 'BRANCH_DETAIL.LOAN_APPROVALS.SUBTITLE' | translate }}
        <span class="font-semibold">{{ 'BRANCH_DETAIL.LOAN_APPROVALS.SUBTITLE_EMPHASIS' | translate }}</span>
      </p>
    </div>
    <ng-container *appHasPermission="['loans', 'update']">
      <button type="button" (click)="openAddModal()" class="btn-primary px-4 py-2 text-sm gap-2 shrink-0">
        <i class="pi pi-plus text-xs"></i> {{ 'BRANCH_DETAIL.LOAN_APPROVALS.ADD_BTN' | translate }}
      </button>
    </ng-container>
  </div>

  <div *ngIf="isLoading" class="flex justify-center py-10">
    <i class="pi pi-spin pi-spinner text-xl text-slate-400"></i>
  </div>

  <div *ngIf="!isLoading && limits.length === 0" class="card p-10 text-center border-dashed">
    <div class="w-14 h-14 rounded-2xl bg-amber-50 dark:bg-amber-900/20 flex items-center justify-center mx-auto mb-3">
      <i class="pi pi-exclamation-triangle text-xl text-amber-500"></i>
    </div>
    <p class="font-bold text-slate-700 dark:text-slate-300">{{ 'BRANCH_DETAIL.LOAN_APPROVALS.EMPTY_TITLE' | translate }}</p>
    <p class="text-sm text-slate-400 mt-1">{{ 'BRANCH_DETAIL.LOAN_APPROVALS.EMPTY_DESC' | translate }}</p>
  </div>

  <div *ngIf="!isLoading && limits.length > 0" class="card divide-y divide-slate-100 dark:divide-slate-800">
    <div *ngFor="let limit of limits" class="p-4 flex items-center gap-4">
      <div class="h-10 w-10 shrink-0 rounded-full bg-primary-600 flex items-center justify-center text-white text-xs font-bold">
        {{ (limit.approver?.firstName?.charAt(0) || '') + (limit.approver?.lastName?.charAt(0) || '') }}
      </div>
      <div class="flex-1 min-w-0">
        <p class="font-bold text-sm text-slate-900 dark:text-white truncate">
          {{ limit.approver?.firstName }} {{ limit.approver?.lastName }}
        </p>
        <p class="text-xs text-slate-400 truncate">{{ limit.approver?.email }}</p>
      </div>

      <div class="flex items-center gap-2 shrink-0">
        <span class="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{{ 'BRANCH_DETAIL.LOAN_APPROVALS.UP_TO' | translate }}</span>
        <input type="number" [(ngModel)]="limit._editAmount" min="0"
               class="w-32 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60
                      text-sm px-2.5 py-1.5 outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20
                      text-slate-800 dark:text-slate-100 font-mono" />
      </div>

      <span class="badge shrink-0" [class.badge-green]="limit.isActive" [class.badge-gray]="!limit.isActive">
        {{ (limit.isActive ? 'COMMON.STATUS.ACTIVE' : 'COMMON.STATUS.INACTIVE') | translate }}
      </span>

      <ng-container *appHasPermission="['loans', 'update']">
        <div class="flex items-center gap-1.5 shrink-0">
          <button type="button" (click)="saveAmount(limit)" [disabled]="limit._saving"
                  [title]="'BRANCH_DETAIL.LOAN_APPROVALS.SAVE_TITLE' | translate" class="h-8 w-8 rounded-lg flex items-center justify-center text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20">
            <i class="pi" [class.pi-check]="!limit._saving" [class.pi-spin]="limit._saving" [class.pi-spinner]="limit._saving"></i>
          </button>
          <button type="button" (click)="toggleActive(limit)" [disabled]="limit._saving"
                  [title]="(limit.isActive ? 'BRANCH_DETAIL.LOAN_APPROVALS.DEACTIVATE_TITLE' : 'BRANCH_DETAIL.LOAN_APPROVALS.ACTIVATE_TITLE') | translate"
                  class="h-8 w-8 rounded-lg flex items-center justify-center text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-900/20">
            <i class="pi" [class.pi-pause]="limit.isActive" [class.pi-play]="!limit.isActive"></i>
          </button>
          <button type="button" (click)="remove(limit)" [disabled]="limit._saving"
                  [title]="'BRANCH_DETAIL.LOAN_APPROVALS.REMOVE_TITLE' | translate" class="h-8 w-8 rounded-lg flex items-center justify-center text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20">
            <i class="pi pi-trash"></i>
          </button>
        </div>
      </ng-container>
    </div>
  </div>
</div>

<!-- Add Approver Modal — p-dialog appendTo="body" rather than a hand-rolled
     fixed inset-0 div: this component is mounted as a tab INSIDE
     branch-detail's own animate-fade-in-up root, whose entrance animation's
     fill-mode "both" leaves a permanent transform on that ancestor after it
     finishes, which would otherwise break a fixed-position modal's true-
     viewport centering and backdrop blur. appendTo="body" portals the
     dialog straight onto <body>, escaping that containing block regardless
     of how deep this component is nested. -->
<p-dialog [(visible)]="showAddModal" [modal]="true" appendTo="body" position="center"
          [style]="{ width: '480px', maxWidth: '95vw' }"
          [draggable]="false" [resizable]="false" [showHeader]="false" [closable]="false"
          contentStyleClass="p-0 bg-transparent">
  <div class="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 p-6 animate-scale-in">
    <h3 class="text-lg font-bold text-slate-900 dark:text-white mb-1">{{ 'BRANCH_DETAIL.LOAN_APPROVALS.MODAL.TITLE' | translate }}</h3>
    <p class="text-sm text-slate-500 dark:text-slate-400 mb-4">
      {{ 'BRANCH_DETAIL.LOAN_APPROVALS.MODAL.SUBTITLE' | translate }}
    </p>

    <div *ngIf="addError" class="flex items-start gap-2.5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 px-4 py-3 mb-4">
      <i class="pi pi-exclamation-triangle text-red-500 text-sm mt-0.5 shrink-0"></i>
      <p class="text-sm text-red-700 dark:text-red-300 flex-1">{{ addError }}</p>
      <button type="button" (click)="addError = ''" class="text-red-400 hover:text-red-600 shrink-0">
        <i class="pi pi-times text-xs"></i>
      </button>
    </div>

    <div class="space-y-4">
      <div class="form-group">
        <label class="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5 block">{{ 'BRANCH_DETAIL.LOAN_APPROVALS.MODAL.APPROVER_LABEL' | translate }}</label>
        <select [(ngModel)]="newApproverId"
                class="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60
                       text-sm px-3 py-2.5 outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20
                       text-slate-800 dark:text-slate-100">
          <option [ngValue]="null" disabled>{{ 'BRANCH_DETAIL.LOAN_APPROVALS.MODAL.SELECT_PLACEHOLDER' | translate }}</option>
          <option *ngFor="let u of eligibleApprovers" [ngValue]="u.id">{{ u.firstName }} {{ u.lastName }} ({{ u.email }})</option>
        </select>
        <p *ngIf="eligibleApprovers.length === 0" class="text-[11px] text-amber-600 mt-1.5">
          {{ 'BRANCH_DETAIL.LOAN_APPROVALS.MODAL.NO_ELIGIBLE' | translate }}
        </p>
      </div>

      <div class="form-group">
        <label class="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5 block">{{ 'BRANCH_DETAIL.LOAN_APPROVALS.MODAL.MAX_AMOUNT_LABEL' | translate }}</label>
        <input type="number" [(ngModel)]="newMaxAmount" min="0" [placeholder]="'BRANCH_DETAIL.LOAN_APPROVALS.MODAL.AMOUNT_PLACEHOLDER' | translate"
               class="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60
                      text-sm px-3 py-2.5 outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20
                      text-slate-800 dark:text-slate-100 font-mono" />
      </div>
    </div>

    <div class="flex gap-3 mt-6">
      <button type="button" (click)="closeAddModal()" [disabled]="isAdding" class="btn-secondary flex-1 py-2.5">{{ 'BRANCH_DETAIL.LOAN_APPROVALS.MODAL.CANCEL_BTN' | translate }}</button>
      <button type="button" (click)="confirmAdd()" [disabled]="isAdding" class="btn-primary flex-1 py-2.5 gap-2">
        <i *ngIf="isAdding" class="pi pi-spin pi-spinner text-xs"></i>
        {{ 'BRANCH_DETAIL.LOAN_APPROVALS.MODAL.ADD_BTN' | translate }}
      </button>
    </div>
  </div>
</p-dialog>
`,
})
export class BranchLoanApprovalsComponent implements OnInit, OnDestroy {
  @Input() bankId!: string;
  @Input() branchId!: string;
  @Input() currentLayout: string = 'standard';

  private http = inject(HttpClient);
  private messageService = inject(MessageService);
  private cdr = inject(ChangeDetectorRef);
  private realtimeService = inject(RealtimeService);
  private translate = inject(TranslateService);
  private destroy$ = new Subject<void>();

  public limits: any[] = [];
  public isLoading = false;
  public allBranchStaff: any[] = [];

  public showAddModal = false;
  public isAdding = false;
  public newApproverId: string | null = null;
  public newMaxAmount: number | null = null;
  public addError = '';

  get eligibleApprovers() {
    const configuredIds = new Set(this.limits.map(l => l.approverId));
    return this.allBranchStaff.filter(u => u.isLoanApprover && !configuredIds.has(u.id));
  }

  ngOnInit() {
    this.fetchLimits();
    this.fetchBranchStaff();

    this.realtimeService.onResource(['loan-approval-limits', 'users'])
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (event.branchId && event.branchId !== this.branchId) return;
        if (event.resource === 'loan-approval-limits') this.fetchLimits();
        else this.fetchBranchStaff();
      });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  public fetchLimits() {
    this.isLoading = true;
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/loan-approval-limits`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          const data = res.data ?? res ?? [];
          this.limits = data.map((l: any) => ({ ...l, _editAmount: Number(l.maxApprovalAmount), _saving: false }));
          this.cdr.markForCheck();
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('BRANCH_DETAIL.LOAN_APPROVALS.TOASTS.LOAD_FAILED') }),
      });
  }

  public fetchBranchStaff() {
    const params = new HttpParams().set('limit', '200').set('offset', '0');
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/staff`, { params })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => { this.allBranchStaff = res.data ?? res ?? []; this.cdr.markForCheck(); },
        error: () => { /* dropdown just stays empty; the list itself still works */ },
      });
  }

  public openAddModal() {
    this.newApproverId = null;
    this.newMaxAmount = null;
    this.addError = '';
    this.showAddModal = true;
  }

  public closeAddModal() {
    if (this.isAdding) return;
    this.showAddModal = false;
  }

  public confirmAdd() {
    if (!this.newApproverId) { this.addError = this.translate.instant('BRANCH_DETAIL.LOAN_APPROVALS.MODAL.SELECT_APPROVER_ERROR'); this.cdr.markForCheck(); return; }
    if (this.newMaxAmount == null || this.newMaxAmount < 0) { this.addError = this.translate.instant('BRANCH_DETAIL.LOAN_APPROVALS.MODAL.INVALID_AMOUNT_ERROR'); this.cdr.markForCheck(); return; }

    this.isAdding = true;
    this.http.post(`/banks/${this.bankId}/branches/${this.branchId}/loan-approval-limits`, {
      approverId: this.newApproverId,
      maxApprovalAmount: this.newMaxAmount,
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isAdding = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('BRANCH_DETAIL.LOAN_APPROVALS.TOASTS.ADDED'), detail: this.translate.instant('BRANCH_DETAIL.LOAN_APPROVALS.TOASTS.APPROVER_ADDED') });
          this.showAddModal = false;
          this.fetchLimits();
        },
        error: (err) => { this.addError = err.error?.message || this.translate.instant('BRANCH_DETAIL.LOAN_APPROVALS.TOASTS.ADD_FAILED'); this.cdr.markForCheck(); },
      });
  }

  public saveAmount(limit: any) {
    limit._saving = true;
    this.http.patch(`/banks/${this.bankId}/branches/${this.branchId}/loan-approval-limits/${limit.id}`, {
      maxApprovalAmount: limit._editAmount,
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { limit._saving = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => this.messageService.add({ severity: 'success', summary: this.translate.instant('BRANCH_DETAIL.LOAN_APPROVALS.TOASTS.SAVED'), detail: this.translate.instant('BRANCH_DETAIL.LOAN_APPROVALS.TOASTS.LIMIT_UPDATED') }),
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('BRANCH_DETAIL.LOAN_APPROVALS.TOASTS.UPDATE_FAILED') }),
      });
  }

  public toggleActive(limit: any) {
    limit._saving = true;
    const isActive = !limit.isActive;
    this.http.patch(`/banks/${this.bankId}/branches/${this.branchId}/loan-approval-limits/${limit.id}`, { isActive })
      .pipe(takeUntil(this.destroy$), finalize(() => { limit._saving = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => { limit.isActive = isActive; },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('BRANCH_DETAIL.LOAN_APPROVALS.TOASTS.UPDATE_FAILED') }),
      });
  }

  public remove(limit: any) {
    limit._saving = true;
    this.http.delete(`/banks/${this.bankId}/branches/${this.branchId}/loan-approval-limits/${limit.id}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { limit._saving = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.limits = this.limits.filter(l => l.id !== limit.id);
          this.messageService.add({ severity: 'success', summary: this.translate.instant('BRANCH_DETAIL.LOAN_APPROVALS.TOASTS.REMOVED'), detail: this.translate.instant('BRANCH_DETAIL.LOAN_APPROVALS.TOASTS.APPROVER_REMOVED') });
          this.cdr.markForCheck();
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('BRANCH_DETAIL.LOAN_APPROVALS.TOASTS.REMOVE_FAILED') }),
      });
  }
}
