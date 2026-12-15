import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { scrollToFirstInvalidField } from '../../../../core/utils/form-scroll.util';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { AuthService } from '../../../auth/auth.service';

import { ButtonComponent } from '../../../../shared/components/ui/button/button.component';
import { ConfirmModalComponent } from '../../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { ToastModule } from 'primeng/toast';
import { HasPermissionDirective } from '../../../../shared/directives/has-permission.directive';
import { BackButtonComponent } from '../../../../shared/components/ui/back-button/back-button.component';
import { getFieldErrorMessage } from '../../../../shared/utils/validation.util';
import { AuditTrailComponent } from '../../../../shared/components/ui/audit-trail/audit-trail.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../../shared/components/ui/search-select/search-select.component';
import { enumSelectOptions } from '../../../../shared/utils/select-options.util';

import { ChangeHistoryModalComponent } from '../../../../shared/components/modals/change-history-modal/change-history-modal.component';

@Component({
  selector: 'app-loan-detail',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    TranslateModule,
    BackButtonComponent,
    ButtonComponent,
    ConfirmModalComponent,
    ToastModule,
    TranslateModule,
    HasPermissionDirective,
    AuditTrailComponent,
    SearchSelectComponent,
    ChangeHistoryModalComponent,
    ],
  templateUrl: './loan-detail.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoanDetailComponent implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private http = inject(HttpClient);
  private fb = inject(FormBuilder);
  private messageService = inject(MessageService);
  private translate = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);
  private authService = inject(AuthService);
  private destroy$ = new Subject<void>();

  get interestAccrualFrequencyOptions(): SearchSelectOption[] {
    return enumSelectOptions(this.translate, 'BANK_DETAIL.PRODUCTS.LOAN_MODAL.ACCRUAL_FREQUENCY',
      ['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY']);
  }
  get feeTypeOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('BANK_DETAIL.PRODUCTS.LOAN_MODAL.FEE_TYPE.NONE') },
      ...enumSelectOptions(this.translate, 'BANK_DETAIL.PRODUCTS.LOAN_MODAL.FEE_TYPE', ['FLAT', 'PERCENTAGE']),
    ];
  }

  public bankId!: string;
  public loanId!: string;
  public loan: any = null;
  
  public isLoading: boolean = true;
  public currentLayout: string = 'standard';

  // Form & Interaction State
  public isEditing = false;
  public isSaving = false;
  public isDeleting = false;
  public showChangeHistory = false;

  /** Already-translated field-key → label map for the shared change-history
   * modal — see that component's own doc comment on why it stays
   * caller-supplied rather than hardcoded there. */
  public get changeHistoryFieldLabels(): Record<string, string> {
    const keys = ['productName', 'description', 'interestRate', 'minLoanAmount', 'maxLoanAmount', 'minTenureMonths', 'maxTenureMonths', 'processingFeeType', 'processingFeeValue', 'penalInterestRate', 'isActive'];
    const map: Record<string, string> = {};
    for (const k of keys) {
      const key = 'LOAN_DETAIL.GENERAL.CHANGE_LOG.FIELDS.' + k;
      const translated = this.translate.instant(key);
      if (translated !== key) map[k] = translated;
    }
    return map;
  }
  public showDeleteModal = false;
  public editForm!: FormGroup;

  ngOnInit() {
    this.initForm();

    this.authService.dashboardLayout$?.pipe(takeUntil(this.destroy$)).subscribe((layout) => {
      this.currentLayout = layout || 'standard';
      this.cdr.markForCheck();
    });

    this.bankId = this.route.snapshot.paramMap.get('bankId') || '';
    this.loanId = this.route.snapshot.paramMap.get('loanId') || '';

    if (this.bankId && this.loanId) {
      this.fetchLoanDetails();
    } else {
      this.handleError(this.translate.instant('LOAN_DETAIL.TOASTS.INVALID_PARAMS'));
    }
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private initForm() {
    this.editForm = this.fb.group({
      productName: ['', Validators.required],
      interestRate: ['', [Validators.required, Validators.min(0)]],
      minLoanAmount: ['', [Validators.required, Validators.min(0)]],
      maxLoanAmount: ['', [Validators.min(0)]],
      maxTenureMonths: ['', [Validators.required, Validators.min(1)]],
      minTenureMonths: ['', [Validators.required, Validators.min(1)]],
      interestAccrualFrequency: ['MONTHLY', Validators.required],
      processingFeeType: [''],
      processingFeeValue: ['', [Validators.min(0)]],
      shareCreditType: [''],
      shareCreditValue: ['', [Validators.min(0)]],
      penalInterestRate: ['', [Validators.min(0), Validators.max(100)]],
      description: ['']
    });
  }

  public fetchLoanDetails() {
    this.isLoading = true;
    this.cdr.markForCheck(); 

    this.http.get<any>(`/banks/${this.bankId}/products/${this.loanId}`)
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          this.isLoading = false;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: (res) => { 
          this.loan = res.data ? res.data : res;
          if (this.isEditing) this.populateForm();
          this.cdr.markForCheck(); 
        },
        error: (err) => {
          this.handleError(err?.error?.message || this.translate.instant('LOAN_DETAIL.TOASTS.LOAD_FAILED'));
        },
      });
  }

  private handleError(message: string) {
    this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: message });
    if (this.bankId) {
        this.router.navigate(['/banks', this.bankId], { queryParams: { tab: 'loansproducts' } });
    } else {
        this.router.navigate(['/dashboard']);
    }
  }

  public getCategoryLabel(val: string | null | undefined): string {
    if (!val) return 'UNKNOWN';
    return `DROPDOWN_VALUES.LOAN_TYPES.${val}`;
  }

  public toggleEditMode() {
    this.isEditing = true;
    this.populateForm();
  }

  private populateForm() {
    if (!this.loan) return;
    this.editForm.patchValue({
      productName: this.loan.productName,
      interestRate: this.loan.interestRate,
      minLoanAmount: this.loan.minLoanAmount,
      maxLoanAmount: this.loan.maxLoanAmount,
      maxTenureMonths: this.loan.maxTenureMonths,
      minTenureMonths: this.loan.minTenureMonths,
      interestAccrualFrequency: this.loan.interestAccrualFrequency || 'MONTHLY',
      processingFeeType: this.loan.processingFeeType || '',
      processingFeeValue: this.loan.processingFeeValue,
      shareCreditType: this.loan.shareCreditType || '',
      shareCreditValue: this.loan.shareCreditValue,
      penalInterestRate: this.loan.penalInterestRate,
      description: this.loan.description
    });
  }

  public cancelEditMode() { 
    this.isEditing = false; 
  }

  public saveDetails() {
    if (this.editForm.invalid) {
      this.editForm.markAllAsTouched();
      this.cdr.detectChanges();
      scrollToFirstInvalidField(document.body);
      return;
    }
    this.isSaving = true;
    const vals = this.editForm.getRawValue();

    const payload = {
      productName: vals.productName.trim(),
      interestRate: Number(vals.interestRate),
      minLoanAmount: Number(vals.minLoanAmount),
      maxLoanAmount: vals.maxLoanAmount !== '' && vals.maxLoanAmount != null ? Number(vals.maxLoanAmount) : null,
      maxTenureMonths: Number(vals.maxTenureMonths),
      minTenureMonths: Number(vals.minTenureMonths),
      interestAccrualFrequency: vals.interestAccrualFrequency || undefined,
      processingFeeType: vals.processingFeeType || null,
      processingFeeValue: vals.processingFeeType && vals.processingFeeValue !== '' && vals.processingFeeValue != null ? Number(vals.processingFeeValue) : null,
      shareCreditType: vals.shareCreditType || null,
      shareCreditValue: vals.shareCreditType && vals.shareCreditValue !== '' && vals.shareCreditValue != null ? Number(vals.shareCreditValue) : null,
      penalInterestRate: vals.penalInterestRate !== '' && vals.penalInterestRate != null ? Number(vals.penalInterestRate) : null,
      description: vals.description?.trim() || null
    };

    this.http.patch(`/banks/${this.bankId}/products/${this.loanId}`, payload)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSaving = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res: any) => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: res.message || this.translate.instant('LOAN_DETAIL.TOASTS.UPDATED') });
          this.fetchLoanDetails(); // Refresh the data
          this.isEditing = false;
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('LOAN_DETAIL.TOASTS.UPDATE_FAILED') })
      });
  }

  public confirmDelete() { 
    this.showDeleteModal = true; 
  }

  public executeDelete() {
    this.isDeleting = true;
    this.http.delete(`/banks/${this.bankId}/products/${this.loanId}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isDeleting = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('LOAN_DETAIL.TOASTS.DELETED_TITLE'), detail: this.translate.instant('LOAN_DETAIL.TOASTS.DELETED') });
          this.showDeleteModal = false;
          setTimeout(() => this.router.navigate(['/banks', this.bankId], { queryParams: { tab: 'loansproducts' } }), 1000);
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('LOAN_DETAIL.TOASTS.DELETE_FAILED') })
      });
  }

  public isFieldInvalid(fieldName: string): boolean {
    const control = this.editForm.get(fieldName);
    return !!(control && control.invalid && (control.dirty || control.touched));
  }

  public errorMsg(fieldName: string, label: string): string {
    return getFieldErrorMessage(this.editForm.get(fieldName), label, this.translate);
  }
}