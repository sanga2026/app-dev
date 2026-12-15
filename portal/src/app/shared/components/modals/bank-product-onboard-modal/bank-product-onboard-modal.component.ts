import { Component, EventEmitter, Input, Output, OnInit, OnDestroy, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';

import { InputTextModule } from 'primeng/inputtext';
import { ButtonComponent } from '../../ui/button/button.component';
import { ModalShellComponent } from '../../ui/modal-shell/modal-shell.component';
import { scrollToFirstInvalidField } from '../../../../core/utils/form-scroll.util';
import { getFieldErrorMessage } from '../../../utils/validation.util';
import { SearchSelectComponent, SearchSelectOption } from '../../ui/search-select/search-select.component';
import { enumSelectOptions } from '../../../utils/select-options.util';


@Component({
  selector: 'app-bank-product-onboard-modal',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, TranslateModule, InputTextModule, ButtonComponent, ModalShellComponent, SearchSelectComponent],
  templateUrl: './bank-product-onboard-modal.component.html'
})
export class BankProductOnboardModalComponent implements OnInit, OnDestroy {
  @Input() visible: boolean = false;
  @Input() bankId!: string;

  @Output() visibleChange = new EventEmitter<boolean>();
  @Output() onProductCreated = new EventEmitter<any>();

  private http = inject(HttpClient);
  private fb = inject(FormBuilder);
  private messageService = inject(MessageService);
  private translate = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();

  public isSubmitting = false;
  public loanForm!: FormGroup;

  // 🚀 Notice we only need the values now. The labels are handled by i18n in the HTML!
  public loanTypes = [
    'PERSONAL_LOAN', 'HOME_LOAN', 'AUTO_LOAN', 'EDUCATION_LOAN',
    'GOLD_LOAN', 'AGRICULTURE_LOAN', 'MICROFINANCE', 'CONSUMER_DURABLE_LOAN',
    'TERM_LOAN', 'WORKING_CAPITAL', 'TRADE_FINANCE', 'SYNDICATED_LOAN', 'BILL_DISCOUNTING',
    'LOAN_AGAINST_DEPOSIT'
  ];

  get loanTypeOptions(): SearchSelectOption[] {
    return enumSelectOptions(this.translate, 'DROPDOWN_VALUES.LOAN_TYPES', this.loanTypes);
  }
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

  ngOnInit() {
    this.initForm();
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private initForm() {
    this.loanForm = this.fb.group({
      productName: ['', [Validators.required, Validators.pattern(/[\S]/), Validators.maxLength(150)]], // Prevents empty space submission
      productType: ['', Validators.required],
      interestRate: ['', [Validators.required, Validators.min(0), Validators.max(100)]],
      minLoanAmount: ['', [Validators.required, Validators.min(0)]],
      maxLoanAmount: ['', [Validators.min(0)]],
      maxTenureMonths: ['', [Validators.required, Validators.min(1), Validators.max(600)]], // Standard 50-year max validation
      minTenureMonths: [6, [Validators.required, Validators.min(1), Validators.max(600)]],
      interestAccrualFrequency: ['MONTHLY', Validators.required],
      processingFeeType: [''],
      processingFeeValue: ['', [Validators.min(0)]],
      shareCreditType: [''],
      shareCreditValue: ['', [Validators.min(0)]],
      penalInterestRate: ['', [Validators.min(0), Validators.max(100)]],
      description: ['', Validators.maxLength(2000)]
    });
  }

  public closeModal() {
    this.loanForm.reset({ productType: '' });
    this.visible = false;
    this.visibleChange.emit(false);
  }

  public onVisibleChange(v: boolean) {
    if (!v) { this.closeModal(); return; }
    this.visible = v;
    this.visibleChange.emit(v);
  }

  public submitLoan() {
    if (this.loanForm.invalid) {
      this.loanForm.markAllAsTouched();
      this.cdr.detectChanges();
      scrollToFirstInvalidField(document.body);
      return;
    }

    this.isSubmitting = true;
    const val = this.loanForm.getRawValue();

    const payload = {
      productCode: val.productType,
      productName: val.productName.trim(),
      interestRate: Number(val.interestRate),
      minLoanAmount: Number(val.minLoanAmount),
      maxLoanAmount: val.maxLoanAmount !== '' && val.maxLoanAmount != null ? Number(val.maxLoanAmount) : undefined,
      maxTenureMonths: Math.floor(Number(val.maxTenureMonths)), // Ensure whole numbers
      minTenureMonths: Math.floor(Number(val.minTenureMonths)),
      interestAccrualFrequency: val.interestAccrualFrequency || undefined,
      processingFeeType: val.processingFeeType || undefined,
      processingFeeValue: val.processingFeeType && val.processingFeeValue !== '' && val.processingFeeValue != null ? Number(val.processingFeeValue) : undefined,
      shareCreditType: val.shareCreditType || undefined,
      shareCreditValue: val.shareCreditType && val.shareCreditValue !== '' && val.shareCreditValue != null ? Number(val.shareCreditValue) : undefined,
      penalInterestRate: val.penalInterestRate !== '' && val.penalInterestRate != null ? Number(val.penalInterestRate) : undefined,
      description: val.description?.trim() || null,
    };

    this.http.post(`/banks/${this.bankId}/products`, payload)
      .pipe(takeUntil(this.destroy$), finalize(() => {
        this.isSubmitting = false;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: (res: any) => {
          // Toast handled by parent, or we can leave it here if preferred. Let's keep it consistent.
          this.onProductCreated.emit(res.data || res);
          this.closeModal();
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('BANK_DETAIL.PRODUCTS.LOAN_MODAL.CREATE_FAILED') })
      });
  }

  public isFieldInvalid(field: string): boolean {
    const ctrl = this.loanForm.get(field);
    return !!(ctrl && ctrl.invalid && (ctrl.dirty || ctrl.touched));
  }

  public errorMsg(field: string, label: string): string {
    return getFieldErrorMessage(this.loanForm.get(field), label, this.translate);
  }
}
