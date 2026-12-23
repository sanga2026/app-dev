import {
  IsString,
  IsNumber,
  Min,
  IsNotEmpty,
  IsUUID,
  IsOptional,
  IsEmail,
  IsArray,
  ValidateNested,
  IsObject,
} from 'class-validator';
import { Type } from 'class-transformer';
import { AttachmentDto } from '../../../common/uploads/attachment.dto';
import { LoanGuarantorDto } from './loan-guarantor.dto';
import { LoanDeductionDto } from './loan-deduction.dto';

export class CreateLoanApplicationDto {
  @IsString()
  @IsNotEmpty({ message: 'Loan Type is mandatory (e.g., PERSONAL, HOME).' })
  loanType: string;

  // Just a structural "must be positive" floor — the REAL minimum (which
  // varies per product, and may not exist at all) is enforced in
  // LoanOnboardingController.initiateLoan() against the selected product's
  // own minLoanAmount. A hardcoded @Min(1000) here ran in the ValidationPipe
  // BEFORE that controller code ever executed, silently rejecting any
  // legitimate loan below ₹1,000 even for a product with a lower (or no)
  // configured minimum.
  @IsNumber()
  @Min(1, { message: 'Requested Amount must be greater than zero.' })
  requestedAmount: number;

  @IsNumber()
  @Min(0.1, { message: 'Interest Rate must be greater than zero.' })
  interestRate: number;

  // Same reasoning as requestedAmount above — the real minimum is enforced
  // per-product in the controller, not hardcoded here.
  @IsNumber()
  @Min(1, { message: 'Term must be greater than zero.' })
  termInMonths: number;

  // Optional link to the BankProductEntity (loan product) this application
  // was created against — lets the loan trace back to which product
  // configuration governed it, and is what makes BankProductService's
  // in-use delete guard possible.
  @IsOptional()
  @IsUUID('4', { message: 'productId must be a valid UUID.' })
  productId?: string;

  // Loan Against Deposit products only — the customer's existing FD/RD
  // account securing this loan. Validated in LoanOnboardingController
  // (ownership, account type, ACTIVE status, 90% LTV against its balance)
  // before the loan is created.
  @IsOptional()
  @IsUUID('4', { message: 'linkedDepositAccountId must be a valid UUID.' })
  linkedDepositAccountId?: string;

  // Optional: defaults to the requester's own bank when omitted.
  @IsOptional()
  @IsUUID('4', { message: 'Bank Identifier (bankId) must be a valid UUID.' })
  bankId?: string;

  @IsUUID('4', {
    message: 'Branch Identifier (branchId) must be a valid UUID.',
  })
  branchId: string;

  // Preferred path: applying for an existing, already-onboarded customer.
  @IsOptional()
  @IsUUID('4', { message: 'customerId must be a valid UUID.' })
  customerId?: string;

  // Legacy path: onboard-and-apply in one step for a brand-new customer.
  @IsOptional()
  @IsString()
  customerName?: string;

  @IsOptional()
  @IsString()
  governmentId?: string;

  @IsOptional()
  @IsEmail({}, { message: 'customerEmail must be a valid email address.' })
  customerEmail?: string;

  @IsOptional()
  @IsString()
  phoneNumber?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  // Supporting documents (income proof, collateral papers, etc.) — optional,
  // uploaded independently via POST /uploads/loans, then attached here so the
  // approver can review them before acting on the application.
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AttachmentDto)
  documents?: AttachmentDto[];

  // Mandatory for any unsecured loan (see
  // LoanOnboardingController.initiateLoan()'s own validateGuarantors() call
  // for the LOAN_AGAINST_DEPOSIT exemption and the sum-must-equal-amount
  // check — both need the resolved product/loanType, so they can't be
  // expressed as class-validator decorators here).
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LoanGuarantorDto)
  guarantors?: LoanGuarantorDto[];

  // Amounts to hold back from the payout and credit to the society's own
  // ledger heads (building fund, welfare fund, ...). The heads themselves are
  // validated against the bank's live chart in
  // LoanOnboardingController.initiateLoan() via resolveLoanDeductions() — a
  // class-validator decorator cannot reach the database, and the rule that
  // matters most (never a member-account control head) can only be answered
  // there.
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LoanDeductionDto)
  deductions?: LoanDeductionDto[];
  /** The bank's own custom fields: { fieldKey: value }. Checked against
   *  the bank's field list by CustomFieldsService. */
  @IsOptional()
  @IsObject()
  customFields?: Record<string, any>;
}
