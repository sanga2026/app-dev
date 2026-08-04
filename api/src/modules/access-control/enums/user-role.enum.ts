export enum UserRole {
  SUPER_ADMIN = 'SUPER_ADMIN',       // Platform Owner (Global Scope)
  SUPPORT = 'SUPPORT',               // Platform Support (Global Scope, ticket/global-data only — no bank/user/loan authority)
  BANK_ADMIN = 'BANK_ADMIN',         // Tenant Owner (Bank Scope)
  BRANCH_MANAGER = 'BRANCH_MANAGER', // Location Lead (Branch Scope)
  LOAN_OFFICER = 'LOAN_OFFICER',     // Loan review/approval specialist (Branch Scope)
  KYC_OFFICER = 'KYC_OFFICER',       // Customer KYC review/approval specialist (Branch Scope)
  AUDITOR = 'AUDITOR',               // Read-only oversight (Bank Scope)
  STAFF = 'STAFF',                   // Operations (Branch Scope)
  CUSTOMER = 'CUSTOMER',             // End User (Personal Scope)
}