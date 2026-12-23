import { DataSource } from 'typeorm';
import { config } from 'dotenv';

import { UserEntity } from '../modules/users/entities/user.entity';
import { GlCatalogueGroupEntity } from '../modules/general-ledger/entities/gl-catalogue-group.entity';
import { GlCatalogueHeadEntity } from '../modules/general-ledger/entities/gl-catalogue-head.entity';
import { GlCatalogueAdoptionEntity } from '../modules/general-ledger/entities/gl-catalogue-adoption.entity';
import { RoleEntity } from '../modules/access-control/entities/role.entity';
import { BankEntity } from '../modules/banks/entities/bank.entity';
import { BankSubscriptionEntity } from '../modules/banks/entities/bank-subscription.entity';
import { SubscriptionPaymentEntity } from '../modules/banks/entities/subscription-payment.entity';
import { BillingReminderRunEntity } from '../modules/banks/entities/billing-reminder-run.entity';
import { BranchSubscriptionEntity } from '../modules/branches/entities/branch-subscription.entity';
import { SubscriptionPlanEntity } from '../modules/banks/entities/subscription-plan.entity';
import { PromotionEntity } from '../modules/banks/entities/promotion.entity';
import { FeatureExclusionEntity } from '../modules/feature-access/entities/feature-exclusion.entity';
import { UsageLogEntity } from '../modules/banks/entities/usage-log.entity';
import { BranchEntity } from '../modules/branches/entities/branch.entity';
import { CustomerEntity } from '../modules/customers/entities/customer.entity';
import { AccountEntity } from '../modules/accounting/entities/account.entity';
import { AccountProductEntity } from '../modules/account-products/entities/account-product.entity';
import { TransactionEntity } from '../modules/accounting/entities/transaction.entity';
import { LoanApplicationEntity } from '../modules/loans/entities/loan-application.entity';
import { LoanAuditLogEntity } from '../modules/loans/entities/loan-audit-log.entity';
import { LoanSettlementAdjustmentEntity } from '../modules/loans/entities/loan-settlement-adjustment.entity';
import { LoanTermsChangeLogEntity } from '../modules/loans/entities/loan-terms-change-log.entity';
import { LoanGuarantorEntity } from '../modules/loans/entities/loan-guarantor.entity';
import { BankProductEntity } from '../modules/bank-products/entities/bank-product.entity';
import { DocumentTypeEntity } from '../modules/master-data/entities/document-type.entity';
import { NumberRangeEntity } from '../modules/number-ranges/entities/number-range.entity';
import { AccessLogEntity } from '../modules/audit/entities/access-log.entity';
import { SessionEntity } from '../modules/auth/session/entities/session.entity';
import { GlobalSettingEntity } from '../modules/global-settings/entities/global-setting.entity';
import { CountryEntity } from '../modules/geography/entities/country.entity';
import { StateEntity } from '../modules/geography/entities/state.entity';
import { TownEntity } from '../modules/geography/entities/town.entity';
import { VillageEntity } from '../modules/geography/entities/village.entity';
import { TalukEntity } from '../modules/geography/entities/taluk.entity';
import { DocumentTemplateEntity } from '../modules/document-templates/entities/document-template.entity';
import { HelpArticleEntity } from '../modules/help-articles/entities/help-article.entity';
import { DocumentTemplateDefaultEntity } from '../modules/document-templates/entities/document-template-default.entity';
import { MessageTemplateEntity } from '../modules/message-templates/entities/message-template.entity';
import { MessageTemplateDefaultEntity } from '../modules/message-templates/entities/message-template-default.entity';
import { MessageSettingEntity } from '../modules/message-templates/entities/message-setting.entity';
import { MessagePreferenceEntity } from '../modules/message-templates/entities/message-preference.entity';
import { MessageLogEntity } from '../modules/message-templates/entities/message-log.entity';
import { SupportAccessViewEntity } from '../modules/support-access/entities/support-access-view.entity';
import { CurrencyEntity } from '../modules/currencies/entities/currency.entity';
import { CustomFieldDefinitionEntity } from '../modules/custom-fields/entities/custom-field-definition.entity';
import { ReferenceListEntryEntity } from '../modules/reference-data/entities/reference-list-entry.entity';
import { PlatformLanguageEntity } from '../modules/platform-languages/entities/platform-language.entity';
import { BankDepositRenewalScheduleEntity } from '../modules/accounting/entities/bank-deposit-renewal-schedule.entity';
import { BankInterestScheduleEntity } from '../modules/accounting/entities/bank-interest-schedule.entity';
import { BranchInterestScheduleEntity } from '../modules/accounting/entities/branch-interest-schedule.entity';
import { BranchDepositRenewalScheduleEntity } from '../modules/accounting/entities/branch-deposit-renewal-schedule.entity';
import { ChatMessageEntity } from '../modules/chat/entities/chat-message.entity';
import { ChatConversationEntity } from '../modules/chat/entities/chat-conversation.entity';
import { ChatConversationMemberEntity } from '../modules/chat/entities/chat-conversation-member.entity';
import { DataAuditLogEntity } from '../modules/audit/entities/data-audit-log.entity';
import { DepositRenewalRunEntity } from '../modules/accounting/entities/deposit-renewal-run.entity';
import { InterestCreditingRunEntity } from '../modules/accounting/entities/interest-crediting-run.entity';
import { LoanApprovalLimitEntity } from '../modules/loans/entities/loan-approval-limit.entity';
import { NotificationEntity } from '../modules/notifications/entities/notification.entity';
import { RecordLockEntity } from '../modules/record-locks/entities/record-lock.entity';
import { EntityChangeLogEntity } from '../common/entities/entity-change-log.entity';
import { SystemLogEntity } from '../modules/system-logs/entities/system-log.entity';
import { TicketCommentEntity } from '../modules/tickets/entities/ticket-comment.entity';
import { TicketEntity } from '../modules/tickets/entities/ticket.entity';
import { SupportAccessGrantEntity } from '../modules/support-access/entities/support-access-grant.entity';
import { SystemMessageEntity } from '../modules/system-messages/entities/system-message.entity';

config();

export const AppDataSource = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432'),
  username: process.env.DB_USERNAME || 'postgres',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_DATABASE || 'banking_os_core',
  entities: [
    UserEntity,
    RoleEntity,
    BankEntity,
    BankSubscriptionEntity,
    SubscriptionPaymentEntity,
    BillingReminderRunEntity,
    BranchSubscriptionEntity,
    SubscriptionPlanEntity,
    PromotionEntity,
    FeatureExclusionEntity,
    UsageLogEntity,
    BranchEntity,
    CustomerEntity,
    AccountEntity,
    AccountProductEntity,
    TransactionEntity,
    LoanApplicationEntity,
    LoanAuditLogEntity,
    LoanSettlementAdjustmentEntity,
    LoanTermsChangeLogEntity,
    LoanGuarantorEntity,
    BankProductEntity,
    DocumentTypeEntity,
    NumberRangeEntity,
    AccessLogEntity,
    SessionEntity,
    GlobalSettingEntity,
    CountryEntity,
    StateEntity,
    TownEntity,
    VillageEntity,
    TalukEntity,
    DocumentTemplateEntity,
    HelpArticleEntity,
    DocumentTemplateDefaultEntity,
    MessageTemplateEntity,
    MessageTemplateDefaultEntity,
    MessageSettingEntity,
    MessagePreferenceEntity,
    MessageLogEntity,
    SupportAccessViewEntity,
    CurrencyEntity,
    CustomFieldDefinitionEntity,
    ReferenceListEntryEntity,
    PlatformLanguageEntity,
    BankDepositRenewalScheduleEntity,
    BankInterestScheduleEntity,
    BranchInterestScheduleEntity,
    BranchDepositRenewalScheduleEntity,
    ChatMessageEntity,
    ChatConversationEntity,
    ChatConversationMemberEntity,
    DataAuditLogEntity,
    DepositRenewalRunEntity,
    InterestCreditingRunEntity,
    LoanApprovalLimitEntity,
    NotificationEntity,
    RecordLockEntity,
    EntityChangeLogEntity,
    SystemLogEntity,
    TicketCommentEntity,
    TicketEntity,
    SupportAccessGrantEntity,
    SystemMessageEntity,
    // The platform's shared chart of accounts. Registered here (unlike the
    // bank-scoped GL entities, which the seed never touches) because
    // 34-gl-catalogue.seed.ts loads it -- both reference only UserEntity,
    // so no bank-side GL chain comes with them.
    GlCatalogueGroupEntity,
    GlCatalogueHeadEntity,
    GlCatalogueAdoptionEntity,
  ],
  // Relative to this file, so it works from src/ (ts-node) and from dist/
  // (the production image runs migrations from compiled JS).
  migrations: [__dirname + '/../database/migrations/*{.ts,.js}'],
  synchronize: false,
});
