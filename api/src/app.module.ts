import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { addTransactionalDataSource } from 'typeorm-transactional';
import { ThrottlerModule } from '@nestjs/throttler';
import { PerUserThrottlerGuard } from './common/guards/per-user-throttler.guard';
import { ScheduleModule } from '@nestjs/schedule';
import { APP_GUARD, APP_INTERCEPTOR, APP_FILTER } from '@nestjs/core';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { BanksModule } from './modules/banks/banks.module';
import { BranchesModule } from './modules/branches/branches.module';
import { CustomersModule } from './modules/customers/customers.module';
import { MakerCheckerModule } from './modules/maker-checker/maker-checker.module';
import { OfflineSyncModule } from './modules/offline-sync/offline-sync.module';
import { DeploymentModule } from './modules/deployment/deployment.module';
import { TenantLifecycleModule } from './modules/tenant-lifecycle/tenant-lifecycle.module';
import { PlatformCustomersModule } from './modules/platform-customers/platform-customers.module';
import { NumberRangeModule } from './modules/number-ranges/number-range.module';
import { NumberSeriesModule } from './modules/number-ranges/number-series.module';
import { DocumentTypeModule } from './modules/master-data/document-type.module';
import { ReferenceDataModule } from './modules/reference-data/reference-data.module';
import { PlatformLanguageModule } from './modules/platform-languages/platform-language.module';
import { BankProductModule } from './modules/bank-products/bank-product.module';
import { RolesModule } from './modules/access-control/role.module';
import { AuditModule } from './modules/audit/audit.module';
import { GlobalSettingsModule } from './modules/global-settings/global-settings.module';
import { FeatureAccessModule } from './modules/feature-access/feature-access.module';
import { GeographyModule } from './modules/geography/geography.module';
import { CurrenciesModule } from './modules/currencies/currencies.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { AccountingModule } from './modules/accounting/accounting.module';
import { GeneralLedgerModule } from './modules/general-ledger/general-ledger.module';
import { CashCountsModule } from './modules/cash-counts/cash-counts.module';
import { PigmyModule } from './modules/pigmy/pigmy.module';
import { TransliterationModule } from './modules/transliteration/transliteration.module';
import { WorkingDateModule } from './modules/working-date/working-date.module';
import { InvestmentsModule } from './modules/investments/investments.module';
import { AccountProductsModule } from './modules/account-products/account-products.module';
import { CustomFieldsModule } from './modules/custom-fields/custom-fields.module';
import { LoansModule } from './modules/loans/loans.module';
import { TicketsModule } from './modules/tickets/tickets.module';
import { ChatModule } from './modules/chat/chat.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { UploadsModule } from './common/uploads/uploads.module';
import { StorageModule } from './common/storage/storage.module';
import { SystemLogsModule } from './modules/system-logs/system-logs.module';
import { EntityChangeLogModule } from './common/services/entity-change-log.module';
import { RecordLockModule } from './modules/record-locks/record-lock.module';
import { ReportsModule } from './modules/reports/reports.module';
import { SupportAccessModule } from './modules/support-access/support-access.module';
import { SystemMessageModule } from './modules/system-messages/system-message.module';
import { SystemLogExceptionFilter } from './modules/system-logs/system-log-exception.filter';
import { AuditInterceptor } from './common/interceptors/audit.interceptor';
import { RealtimeInterceptor } from './common/interceptors/realtime.interceptor';
import { UsageMeterInterceptor } from './common/interceptors/usage-meter.interceptor';
import { AuditIdentityInterceptor } from './common/interceptors/audit-identity.interceptor';
import { MessageTranslationInterceptor } from './common/interceptors/message-translation.interceptor';
import { RealtimeModule } from './common/realtime/realtime.module';
import { MailModule } from './common/mail/mail.module';
import { SmsWhatsappModule } from './common/sms-whatsapp/sms-whatsapp.module';
import { MessagingModule } from './common/messaging/messaging.module';
import { RlsHealthService } from './common/tenant/rls-health.service';
import { TenantTransactionInterceptor } from './common/tenant/tenant-transaction.interceptor';

// Entities
import { UserEntity } from './modules/users/entities/user.entity';
import { LoanApplicationEntity } from './modules/loans/entities/loan-application.entity';
import { BankEntity } from './modules/banks/entities/bank.entity';
import { BankSubscriptionEntity } from './modules/banks/entities/bank-subscription.entity';
import { SubscriptionPlanEntity } from './modules/banks/entities/subscription-plan.entity';
import { PromotionEntity } from './modules/banks/entities/promotion.entity';
import { FeatureExclusionEntity } from './modules/feature-access/entities/feature-exclusion.entity';
import { UsageLogEntity } from './modules/banks/entities/usage-log.entity';
import { BranchEntity } from './modules/branches/entities/branch.entity';
import { CustomerEntity } from './modules/customers/entities/customer.entity';
import { LoanAuditLogEntity } from './modules/loans/entities/loan-audit-log.entity';
import { AccountEntity } from './modules/accounting/entities/account.entity';
import { AccountProductEntity } from './modules/account-products/entities/account-product.entity';
import { RoleEntity } from './modules/access-control/entities/role.entity';
import { GlobalSettingEntity } from './modules/global-settings/entities/global-setting.entity';
import { AccessLogEntity } from './modules/audit/entities/access-log.entity';
import { DataAuditLogEntity } from './modules/audit/entities/data-audit-log.entity';
import { SessionEntity } from './modules/auth/session/entities/session.entity';
import { CountryEntity } from './modules/geography/entities/country.entity';
import { StateEntity } from './modules/geography/entities/state.entity';
import { TownEntity } from './modules/geography/entities/town.entity';
import { VillageEntity } from './modules/geography/entities/village.entity';
import { TalukEntity } from './modules/geography/entities/taluk.entity';
import { DocumentTemplateEntity } from './modules/document-templates/entities/document-template.entity';
import { DocumentTemplateDefaultEntity } from './modules/document-templates/entities/document-template-default.entity';
import { DocumentTemplatesModule } from './modules/document-templates/document-templates.module';
import { MessageTemplateEntity } from './modules/message-templates/entities/message-template.entity';
import { MessageTemplateDefaultEntity } from './modules/message-templates/entities/message-template-default.entity';
import { MessageSettingEntity } from './modules/message-templates/entities/message-setting.entity';
import { MessagePreferenceEntity } from './modules/message-templates/entities/message-preference.entity';
import { MessageLogEntity } from './modules/message-templates/entities/message-log.entity';
import { SupportAccessViewEntity } from './modules/support-access/entities/support-access-view.entity';
import { MessageTemplatesModule } from './modules/message-templates/message-templates.module';
import { HelpArticlesModule } from './modules/help-articles/help-articles.module';
import { HelpArticleEntity } from './modules/help-articles/entities/help-article.entity';
import { BankProductEntity } from './modules/bank-products/entities/bank-product.entity';
import { DocumentTypeEntity } from './modules/master-data/entities/document-type.entity';
import { NumberRangeEntity } from './modules/number-ranges/entities/number-range.entity';
import { TransactionEntity } from './modules/accounting/entities/transaction.entity';
import { CurrencyEntity } from './modules/currencies/entities/currency.entity';
import { CustomFieldDefinitionEntity } from './modules/custom-fields/entities/custom-field-definition.entity';
import { LoanApprovalLimitEntity } from './modules/loans/entities/loan-approval-limit.entity';
import { TicketEntity } from './modules/tickets/entities/ticket.entity';
import { TicketCommentEntity } from './modules/tickets/entities/ticket-comment.entity';
import { ChatMessageEntity } from './modules/chat/entities/chat-message.entity';
import { ChatConversationEntity } from './modules/chat/entities/chat-conversation.entity';
import { ChatConversationMemberEntity } from './modules/chat/entities/chat-conversation-member.entity';
import { SystemLogEntity } from './modules/system-logs/entities/system-log.entity';
import { RecordLockEntity } from './modules/record-locks/entities/record-lock.entity';
import { SupportAccessGrantEntity } from './modules/support-access/entities/support-access-grant.entity';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),

    // Rate limiting: default 120 req/min; auth endpoints override with stricter limits
    ThrottlerModule.forRoot([{ name: 'global', ttl: 60000, limit: 120 }]),

    // First scheduled-job infrastructure in this app — backs
    // InterestCreditingService's daily automatic interest posting (see
    // accounting.module.ts). Every other "as-of-now" computation in this
    // app is still deliberately lazy/on-read (loan accrual previews, etc.)
    // — this is the one place real money actually gets credited on a
    // schedule rather than only when a human-triggered event touches the account.
    ScheduleModule.forRoot(),

    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        // Tied directly to RLS_ENFORCED, not a separate override — deliberately
        // makes "boot-assert RLS is really active" (rls-health.service.ts) and
        // "actually connect as the restricted runtime role" the SAME flag, so
        // the two can never drift out of sync (e.g. RLS_ENFORCED=true while
        // still connecting as the superuser, which would just fail the boot
        // assertion instead of silently no-op'ing RLS). DB_USERNAME/DB_PASSWORD
        // stay the CLI/migration credentials (postgres, schema-altering)
        // always — banking_os_app has no CREATE/ALTER privileges and must
        // never run migrations.
        const rlsEnforced = config.get<string>('RLS_ENFORCED') === 'true';
        return {
        type: 'postgres',
        host: config.get<string>('DB_HOST', 'localhost'),
        port: config.get<number>('DB_PORT', 5432),
        username: rlsEnforced ? 'banking_os_app' : config.get<string>('DB_USERNAME', 'postgres'),
        password: rlsEnforced ? config.get<string>('DB_APP_PASSWORD') : config.get<string>('DB_PASSWORD'),
        database: config.get<string>('DB_DATABASE', 'banking_os_core'),
        entities: [
          UserEntity,
          RoleEntity,
          LoanApplicationEntity,
          LoanAuditLogEntity,
          BankProductEntity,
          BankEntity,
          BankSubscriptionEntity,
          SubscriptionPlanEntity,
          PromotionEntity,
          UsageLogEntity,
          BranchEntity,
          CustomerEntity,
          AccountEntity,
          AccountProductEntity,
          TransactionEntity,
          DocumentTypeEntity,
          NumberRangeEntity,
          AccessLogEntity,
          DataAuditLogEntity,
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
          LoanApprovalLimitEntity,
          TicketEntity,
          TicketCommentEntity,
          ChatMessageEntity,
          ChatConversationEntity,
          ChatConversationMemberEntity,
          FeatureExclusionEntity,
          SystemLogEntity,
          RecordLockEntity,
          SupportAccessGrantEntity,
        ],
        autoLoadEntities: true,
        // Was `NODE_ENV !== 'production'` — every dev DB was schema-synced
        // and would have silently had zero RLS, since policies aren't
        // expressible via decorators and don't exist in a freshly-synced
        // DB (the worst possible failure mode for a security control: it
        // silently isn't there). Migrations are the only path to schema
        // changes now, in every environment — see
        // api/src/database/migrations/ and RlsHealthService's boot
        // assertion, which independently verifies RLS is actually active
        // when RLS_ENFORCED=true.
        synchronize: false,
        migrations: [__dirname + '/database/migrations/*{.ts,.js}'],
        // Dev convenience only — production applies migrations as an
        // explicit, reviewed deploy step (`npm run migration:run`), never
        // automatically on boot.
        migrationsRun: config.get<string>('NODE_ENV') !== 'production',
        // Full SQL logging is opt-in (DB_LOGGING=true). It used to be on in
        // every non-production run, and printing + highlighting every
        // statement synchronously made each request 10-20x slower — a page
        // that loads in 0.2s took 3s, and parallel calls queued behind each
        // other. Errors, warnings and slow queries are always logged.
        logging: config.get<string>('DB_LOGGING') === 'true' ? true : ['error', 'warn'],
        maxQueryExecutionTime: 500,
        extra: {
          // Once RLS_ENFORCED is on, TenantTransactionInterceptor holds a
          // pooled connection for a request's full duration instead of
          // per-statement (see its own doc comment) — raised from the
          // default 10 so normal traffic doesn't exhaust the pool.
          max: 30,
          // Without this, a handler that never resolves its transaction
          // (a bug, a hung await) pins a connection forever once every
          // request is a transaction. 30s is generous for this app's
          // slowest known operations (bulk exports, PDF statements).
          idle_in_transaction_session_timeout: 30000,
          statement_timeout: 30000,
        },
        };
      },
      // Patches the DataSource so `typeorm-transactional`'s ALS-backed
      // manager resolution actually applies to it — without this, the
      // `@Transactional()`/`runInTransaction()` machinery TenantTransaction
      // Interceptor and the 16 converted service methods rely on would be a
      // no-op no matter how many repositories call into it.
      dataSourceFactory: async (options) => {
        if (!options) throw new Error('TypeORM DataSourceOptions missing in dataSourceFactory.');
        return addTransactionalDataSource(new DataSource(options));
      },
    }),

    MailModule,
    SmsWhatsappModule,
    MessagingModule,
    AuthModule,
    RolesModule,
    UsersModule,
    BanksModule,
    BranchesModule,
    CustomersModule,
    MakerCheckerModule,
    OfflineSyncModule,
    DocumentTemplatesModule,
    MessageTemplatesModule,
    HelpArticlesModule,
    DeploymentModule,
    TenantLifecycleModule,
    PlatformCustomersModule,
    NumberRangeModule,
    NumberSeriesModule,
    DocumentTypeModule,
    ReferenceDataModule,
    PlatformLanguageModule,
    BankProductModule,
    AuditModule,
    GlobalSettingsModule,
    FeatureAccessModule,
    GeographyModule,
    CurrenciesModule,
    DashboardModule,
    AccountingModule,
    GeneralLedgerModule,
    CashCountsModule,
    PigmyModule,
    TransliterationModule,
    WorkingDateModule,
    InvestmentsModule,
    AccountProductsModule,
    CustomFieldsModule,
    LoansModule,
    TicketsModule,
    ChatModule,
    NotificationsModule,
    StorageModule,
    UploadsModule,
    RealtimeModule,
    SystemLogsModule,
    EntityChangeLogModule,
    RecordLockModule,
    ReportsModule,
    SupportAccessModule,
    SystemMessageModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // Per person when signed in, per IP otherwise — see PerUserThrottlerGuard.
    { provide: APP_GUARD, useClass: PerUserThrottlerGuard },
    // Outermost of all — its response-side transform runs LAST (right
    // before the response reaches the client), after every interceptor
    // below has already seen/logged/broadcast the ORIGINAL, untranslated
    // body. See its own doc comment.
    { provide: APP_INTERCEPTOR, useClass: MessageTranslationInterceptor },
    // MUST be next: wraps the whole request (including every other
    // interceptor below) in one transaction and sets the RLS session
    // variables every policy keys off. See its own doc comment for why
    // this has to run outermost (of the transactional ones) and why it's
    // unconditional, not gated behind RLS_ENFORCED.
    { provide: APP_INTERCEPTOR, useClass: TenantTransactionInterceptor },
    // Global data-change audit trail — logs all POST/PATCH/DELETE results
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
    // Global live-update push — broadcasts a "changed" event over WebSocket after
    // every successful mutation, so the frontend never needs a hard refresh.
    { provide: APP_INTERCEPTOR, useClass: RealtimeInterceptor },
    // Global billing usage meter — logs one row per successfully-authorized
    // request, keyed off exactly what PermissionsGuard resolved. See
    // UsageMeterInterceptor and BankSubscriptionService for how this feeds
    // Pay-As-You-Go/Tiered billing and the Subscription tab's live usage
    // transparency dashboards.
    { provide: APP_INTERCEPTOR, useClass: UsageMeterInterceptor },
    // Global audit-identity scrub — replaces every creator/updater relation
    // in an outgoing response with a trimmed, viewer-aware AuditActor (real
    // name, or "System" when the actor is a Platform Owner and the viewer
    // isn't platform-tier). See audit-identity.interceptor.ts /
    // audit-identity.util.ts.
    { provide: APP_INTERCEPTOR, useClass: AuditIdentityInterceptor },
    // Global safety net — every otherwise-unlogged 500 (and a short list of
    // noteworthy 4xx) lands in System Logs with a real stack trace and
    // tenant/user context. See system-log-exception.filter.ts.
    { provide: APP_FILTER, useClass: SystemLogExceptionFilter },
    // Boot-time RLS assertion — inert unless RLS_ENFORCED=true, see the
    // service's own doc comment. Refuses to start rather than silently run
    // with the backstop not actually active.
    RlsHealthService,
  ],
})
export class AppModule {}
