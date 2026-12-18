import { Component, OnInit, OnDestroy, Input, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HasPermissionDirective } from '../../../../../../shared/directives/has-permission.directive';
import { RealtimeService } from '../../../../../../core/services/realtime.service';
import { ButtonComponent } from '../../../../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../../../../shared/components/ui/modal-shell/modal-shell.component';
import { ConfirmModalComponent } from '../../../../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../../../../shared/components/ui/search-select/search-select.component';

/**
 * A branch's voucher approval table — the third of the family alongside
 * BranchLoanApprovalsComponent and BranchKycApproversComponent, and like the
 * KYC one it carries no per-approver amount: how large a voucher may be is
 * the bank's own threshold, a policy about the voucher rather than about the
 * person. See VoucherApproverEntity on the backend for the routing and
 * auto-post semantics this screen configures.
 *
 * The eligible-approver list is fetched from the server's own /eligible
 * endpoint rather than filtered client-side from the branch roster: the
 * server already knows exactly who create() would accept (flagged, active,
 * not already configured), so the picker can't offer someone that would then
 * be rejected on submit.
 */
@Component({
  selector: 'app-branch-voucher-approvers',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, HasPermissionDirective, ButtonComponent, ModalShellComponent, ConfirmModalComponent, SearchSelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './branch-voucher-approvers.component.html',
})
export class BranchVoucherApproversComponent implements OnInit, OnDestroy {
  @Input() bankId!: string;
  @Input() branchId!: string;

  private http = inject(HttpClient);
  private messageService = inject(MessageService);
  private cdr = inject(ChangeDetectorRef);
  private realtimeService = inject(RealtimeService);
  private translate = inject(TranslateService);
  private destroy$ = new Subject<void>();

  public approvers: any[] = [];
  public isLoading = false;

  public showAddModal = false;
  public isAdding = false;
  public eligible: any[] = [];
  public eligibleLoading = false;
  public selectedApproverId = '';
  public approverSearch = '';
  public addError = '';

  // Removing an approver silently changes who this branch's vouchers route
  // to — and removing the LAST one flips the branch to posting every voucher
  // straight into the books with no second pair of eyes. That deserves a
  // confirmation, not a single stray click on a trash icon.
  public removeTarget: any = null;
  public isRemoving = false;

  private base(): string {
    return `/banks/${this.bankId}/branches/${this.branchId}/voucher-approvers`;
  }

  /** Name/email/staff-ID substring match, so a large branch roster stays
   * navigable in the picker without leaving the modal. */
  /** The picker's choices: name, with the staff ID / email under it. */
  get approverOptions(): SearchSelectOption[] {
    return this.eligible.map((u) => ({ value: u.id, label: this.fullName(u), sublabel: this.identifier(u), searchText: `${u.email ?? ''} ${u.username ?? ''}` }));
  }

  get filteredEligible(): any[] {
    const q = this.approverSearch.trim().toLowerCase();
    if (!q) return this.eligible;
    return this.eligible.filter((u) =>
      [u.firstName, u.middleName, u.lastName, u.email, u.staffId, u.username]
        .filter(Boolean)
        .some((v: string) => String(v).toLowerCase().includes(q)),
    );
  }

  fullName(u: any): string {
    return [u?.firstName, u?.middleName, u?.lastName].filter(Boolean).join(' ');
  }

  /** Email is nullable on a staff record (someone onboarded with only a
   * phone has none) — fall back to whatever identifier they do have rather
   * than rendering a blank or a literal "null" beside their name. */
  identifier(u: any): string {
    return u?.email || u?.staffId || u?.username || '';
  }

  initials(u: any): string {
    return ((u?.firstName?.charAt(0) || '') + (u?.lastName?.charAt(0) || '')).toUpperCase();
  }

  ngOnInit() {
    this.fetchApprovers();
    this.realtimeService.onResource(['voucher-approvers', 'users'])
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (event.branchId && event.branchId !== this.branchId) return;
        this.fetchApprovers();
      });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  public fetchApprovers() {
    this.isLoading = true;
    this.http.get<any>(this.base())
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          this.approvers = (res.data ?? res ?? []).map((a: any) => ({ ...a, _saving: false }));
          this.cdr.markForCheck();
        },
        error: (err) => this.messageService.add({
          severity: 'error',
          summary: this.translate.instant('COMMON.ERROR'),
          detail: err.error?.message || this.translate.instant('BRANCH_DETAIL.VOUCHER_APPROVERS.TOASTS.LOAD_FAILED'),
        }),
      });
  }

  public openAddModal() {
    this.selectedApproverId = '';
    this.approverSearch = '';
    this.addError = '';
    this.showAddModal = true;
    this.eligibleLoading = true;
    this.http.get<any>(`${this.base()}/eligible`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.eligibleLoading = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => { this.eligible = res.data ?? res ?? []; this.cdr.markForCheck(); },
        error: () => { this.eligible = []; },
      });
  }

  public closeAddModal() {
    if (this.isAdding) return;
    this.showAddModal = false;
  }

  public confirmAdd() {
    if (!this.selectedApproverId) {
      this.addError = this.translate.instant('BRANCH_DETAIL.VOUCHER_APPROVERS.MODAL.SELECT_APPROVER_ERROR');
      this.cdr.markForCheck();
      return;
    }
    this.isAdding = true;
    this.addError = '';
    this.http.post(this.base(), { approverId: this.selectedApproverId })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isAdding = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.messageService.add({
            severity: 'success',
            summary: this.translate.instant('BRANCH_DETAIL.VOUCHER_APPROVERS.TOASTS.ADDED'),
            detail: this.translate.instant('BRANCH_DETAIL.VOUCHER_APPROVERS.TOASTS.APPROVER_ADDED'),
          });
          this.showAddModal = false;
          this.fetchApprovers();
        },
        error: (err) => {
          this.addError = err.error?.message || this.translate.instant('BRANCH_DETAIL.VOUCHER_APPROVERS.TOASTS.ADD_FAILED');
          this.cdr.markForCheck();
        },
      });
  }

  public toggleActive(row: any) {
    row._saving = true;
    const isActive = !row.isActive;
    this.http.patch(`${this.base()}/${row.id}`, { isActive })
      .pipe(takeUntil(this.destroy$), finalize(() => { row._saving = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => { row.isActive = isActive; },
        error: (err) => this.messageService.add({
          severity: 'error',
          summary: this.translate.instant('COMMON.ERROR'),
          detail: err.error?.message || this.translate.instant('BRANCH_DETAIL.VOUCHER_APPROVERS.TOASTS.UPDATE_FAILED'),
        }),
      });
  }

  public askRemove(row: any) {
    this.removeTarget = row;
  }

  public get isRemovingLastApprover(): boolean {
    return !!this.removeTarget && this.approvers.filter((a) => a.isActive).length <= 1 && this.removeTarget.isActive;
  }

  public confirmRemove() {
    if (this.removeTarget) this.remove(this.removeTarget);
  }

  public remove(row: any) {
    row._saving = true;
    this.isRemoving = true;
    this.http.delete(`${this.base()}/${row.id}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { row._saving = false; this.isRemoving = false; this.removeTarget = null; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.approvers = this.approvers.filter((a) => a.id !== row.id);
          this.messageService.add({
            severity: 'success',
            summary: this.translate.instant('BRANCH_DETAIL.VOUCHER_APPROVERS.TOASTS.REMOVED'),
            detail: this.translate.instant('BRANCH_DETAIL.VOUCHER_APPROVERS.TOASTS.APPROVER_REMOVED'),
          });
          this.cdr.markForCheck();
        },
        error: (err) => this.messageService.add({
          severity: 'error',
          summary: this.translate.instant('COMMON.ERROR'),
          detail: err.error?.message || this.translate.instant('BRANCH_DETAIL.VOUCHER_APPROVERS.TOASTS.REMOVE_FAILED'),
        }),
      });
  }
}
