import { Component, OnInit, OnDestroy, Input, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HasPermissionDirective } from '../../../../../../shared/directives/has-permission.directive';
import { RealtimeService } from '../../../../../../core/services/realtime.service';
import { ButtonComponent } from '../../../../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../../../../shared/components/ui/modal-shell/modal-shell.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../../../../shared/components/ui/search-select/search-select.component';

@Component({
  selector: 'app-branch-loan-approvals',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, HasPermissionDirective, ButtonComponent, ModalShellComponent, SearchSelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './branch-loan-approvals.component.html',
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
  public newApproverId: string = '';
  public newMaxAmount: number | null = null;
  public addError = '';

  get eligibleApprovers() {
    const configuredIds = new Set(this.limits.map(l => l.approverId));
    return this.allBranchStaff.filter(u => u.isLoanApprover && !configuredIds.has(u.id));
  }
  get approverOptions(): SearchSelectOption[] {
    return this.eligibleApprovers.map((u) => ({ value: u.id, label: `${u.firstName} ${u.lastName} (${u.email})` }));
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
    this.newApproverId = '';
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
