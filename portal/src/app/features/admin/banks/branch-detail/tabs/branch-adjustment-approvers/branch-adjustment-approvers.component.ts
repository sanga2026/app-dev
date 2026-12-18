import { Component, OnInit, OnDestroy, Input, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../../../../../auth/auth.service';
import { ButtonComponent } from '../../../../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../../../../shared/components/ui/modal-shell/modal-shell.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../../../../shared/components/ui/search-select/search-select.component';
import { ConfirmModalComponent } from '../../../../../../shared/components/modals/confirm-modal/confirm-modal.component';

/**
 * Who approves this branch's year-end ledger adjustments, each up to an
 * amount — the same table as loan approvers.
 *
 * An approver's own adjustment within their limit posts straight away (and
 * is recorded as approved by them); above it, or anyone else's, goes to an
 * approver whose limit covers it. While nobody is named, the branch's own
 * staff whose role may approve adjustments (the branch manager) approve with
 * no limit; failing that, the bank's officers.
 *
 * Only bank-level users keep this list — a branch manager setting their own
 * limit would defeat it — so a branch user sees it read-only.
 */
@Component({
  selector: 'app-branch-adjustment-approvers',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ButtonComponent, ModalShellComponent, SearchSelectComponent, ConfirmModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './branch-adjustment-approvers.component.html',
})
export class BranchAdjustmentApproversComponent implements OnInit, OnDestroy {
  @Input() bankId!: string;
  @Input() branchId!: string;

  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private messageService = inject(MessageService);
  private cdr = inject(ChangeDetectorRef);
  private translate = inject(TranslateService);
  private destroy$ = new Subject<void>();

  rows: any[] = [];
  fallback: any[] = [];
  fallbackKind: 'BRANCH' | 'BANK' | null = null;
  isLoading = false;

  eligible: any[] = [];
  eligibleLoading = false;
  showAddModal = false;
  isAdding = false;
  newApproverId = '';
  newMaxAmount: number | null = null;
  addError = '';

  removeTarget: any = null;
  isRemoving = false;

  /** Same right as the loan, KYC and voucher tabs: the bank admin, or the
   *  branch manager for his own branch. */
  get canEdit(): boolean {
    return this.auth.hasPermission('loan-approval-limits', 'create');
  }

  private get meId(): string | null { return this.auth.getUserProfile()?.id ?? null; }
  private get isBranchUser(): boolean { return !!this.auth.getUserProfile()?.branchId; }

  /** A branch user never sets their own limit: it is what lets their own
   *  adjustment post without anyone else (the server refuses it too). */
  isOwnRow(row: any): boolean { return this.isBranchUser && !!row && row.approverId === this.meId; }
  canEditRow(row: any): boolean { return this.canEdit && !this.isOwnRow(row); }

  get approverOptions(): SearchSelectOption[] {
    return this.eligible.filter((u) => !(this.isBranchUser && u.id === this.meId)).map((u) => {
      const name = [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username;
      const where = u.bankLevel ? this.translate.instant('BRANCH_DETAIL.ADJUSTMENT_APPROVERS.BANK_LEVEL') : '';
      return { value: u.id, label: name, sublabel: [u.email || u.username, where].filter(Boolean).join(' · '), searchText: `${u.email ?? ''} ${u.username ?? ''}` };
    });
  }

  get fallbackNames(): string {
    return this.fallback.map((u) => [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username).join(', ');
  }

  ngOnInit() { this.fetch(); }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  private base() { return `/banks/${this.bankId}/ledger`; }

  fetch() {
    if (!this.bankId || !this.branchId) return;
    this.isLoading = true;
    this.http.get<any>(`${this.base()}/branches/${this.branchId}/adjustment-approvers`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          const d = res?.data ?? {};
          this.rows = (d.items ?? []).map((r: any) => ({ ...r, _editAmount: r.maxAmount, _saving: false }));
          this.fallback = d.fallback ?? [];
          this.fallbackKind = d.fallbackKind ?? null;
        },
        error: (err) => this.toast('error', err?.error?.message || this.translate.instant('BRANCH_DETAIL.ADJUSTMENT_APPROVERS.TOASTS.LOAD_FAILED')),
      });
  }

  openAddModal() {
    this.newApproverId = '';
    this.newMaxAmount = null;
    this.addError = '';
    this.showAddModal = true;
    this.eligibleLoading = true;
    this.http.get<any>(`${this.base()}/branches/${this.branchId}/adjustment-approvers/eligible`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.eligibleLoading = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (res) => { this.eligible = res?.data ?? []; }, error: () => { this.eligible = []; } });
  }

  closeAddModal() { if (!this.isAdding) this.showAddModal = false; }

  /** Blank means no limit; otherwise a whole-paise amount of at least zero. */
  private limitOf(v: any): number | null | undefined {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    if (!isFinite(n) || n < 0 || Math.round(n * 100) !== n * 100) return undefined;
    return n;
  }

  confirmAdd() {
    if (!this.newApproverId) { this.addError = this.translate.instant('BRANCH_DETAIL.ADJUSTMENT_APPROVERS.MODAL.SELECT_ERROR'); this.cdr.markForCheck(); return; }
    const max = this.limitOf(this.newMaxAmount);
    if (max === undefined) { this.addError = this.translate.instant('BRANCH_DETAIL.ADJUSTMENT_APPROVERS.MODAL.AMOUNT_ERROR'); this.cdr.markForCheck(); return; }
    this.isAdding = true;
    this.http.post(`${this.base()}/branches/${this.branchId}/adjustment-approvers`, { approverId: this.newApproverId, maxAmount: max })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isAdding = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => { this.showAddModal = false; this.toast('success', this.translate.instant('BRANCH_DETAIL.ADJUSTMENT_APPROVERS.TOASTS.ADDED')); this.fetch(); },
        error: (err) => { this.addError = err?.error?.message || this.translate.instant('BRANCH_DETAIL.ADJUSTMENT_APPROVERS.TOASTS.UPDATE_FAILED'); this.cdr.markForCheck(); },
      });
  }

  saveAmount(row: any) {
    const max = this.limitOf(row._editAmount);
    if (max === undefined) { this.toast('error', this.translate.instant('BRANCH_DETAIL.ADJUSTMENT_APPROVERS.MODAL.AMOUNT_ERROR')); return; }
    this.patch(row, { maxAmount: max }, () => { row.maxAmount = max; this.toast('success', this.translate.instant('BRANCH_DETAIL.ADJUSTMENT_APPROVERS.TOASTS.SAVED')); });
  }

  toggleActive(row: any) {
    const isActive = !row.isActive;
    this.patch(row, { isActive }, () => { row.isActive = isActive; this.fetch(); });
  }

  private patch(row: any, body: any, done: () => void) {
    row._saving = true;
    this.http.patch(`${this.base()}/adjustment-approvers/${row.id}`, body)
      .pipe(takeUntil(this.destroy$), finalize(() => { row._saving = false; this.cdr.markForCheck(); }))
      .subscribe({ next: done, error: (err) => this.toast('error', err?.error?.message || this.translate.instant('BRANCH_DETAIL.ADJUSTMENT_APPROVERS.TOASTS.UPDATE_FAILED')) });
  }

  askRemove(row: any) { this.removeTarget = row; }

  get isRemovingLastApprover(): boolean {
    return !!this.removeTarget?.isActive && this.rows.filter((r) => r.isActive).length <= 1;
  }

  confirmRemove() {
    const row = this.removeTarget;
    if (!row) return;
    this.isRemoving = true;
    this.http.delete(`${this.base()}/adjustment-approvers/${row.id}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isRemoving = false; this.removeTarget = null; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => { this.toast('success', this.translate.instant('BRANCH_DETAIL.ADJUSTMENT_APPROVERS.TOASTS.REMOVED')); this.fetch(); },
        error: (err) => this.toast('error', err?.error?.message || this.translate.instant('BRANCH_DETAIL.ADJUSTMENT_APPROVERS.TOASTS.UPDATE_FAILED')),
      });
  }

  initials(r: any): string {
    return (r?.name || r?.username || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((x: string) => x[0]).join('').toUpperCase();
  }

  private toast(severity: 'success' | 'error', detail: string) {
    this.messageService.add({ severity, summary: this.translate.instant(severity === 'success' ? 'COMMON.SUCCESS' : 'COMMON.ERROR'), detail });
  }
}
