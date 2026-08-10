import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
import { APP_GUARD, APP_INTERCEPTOR, APP_FILTER } from '@nestjs/core';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { BanksModule } from './modules/banks/banks.module';
import { BranchesModule } from './modules/branches/branches.module';
import { CustomersModule } from './modules/customers/customers.module';
import { MakerCheckerModule } from './modules/maker-checker/maker-checker.module';
import { NumberRangeModule } from './modules/number-ranges/number-range.module';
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
import { AccountProductsModule } from './modules/account-products/account-products.module';
import { CustomFieldsModule } from './modules/custom-fields/custom-fields.module';
import { LoansModule } from './modules/loans/loans.module';
import { TicketsModule } from './modules/tickets/tickets.module';
import { ChatModule } from './modules/chat/chat.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { UploadsModule } from './common/uploads/uploads.module';
import { SystemLogsModule } from './modules/system-logs/system-logs.module';
import { RecordLockModule } from './modules/record-locks/record-lock.module';
import { ReportsModule } from './modules/reports/reports.module';
import { SystemLogExceptionFilter } from './modules/system-logs/system-log-exception.filter';
import { AuditInterceptor } from './common/interceptors/audit.interceptor';
import { RealtimeInterceptor } from './common/interceptors/realtime.interceptor';
import { UsageMeterInterceptor } from './common/interceptors/usage-meter.interceptor';
import { AuditIdentityInterceptor } from './common/interceptors/audit-identity.interceptor';
import { RealtimeModule } from './common/realtime/realtime.module';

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
import { SystemLogEntity } from './modules/system-logs/entities/system-log.entity';
import { RecordLockEntity } from './modules/record-locks/entities/record-lock.entity';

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
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get<string>('DB_HOST', 'localhost'),
        port: config.get<number>('DB_PORT', 5432),
        username: config.get<string>('DB_USERNAME', 'postgres'),
        password: config.get<string>('DB_PASSWORD'),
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
          CurrencyEntity,
          CustomFieldDefinitionEntity,
          LoanApprovalLimitEntity,
          TicketEntity,
          TicketCommentEntity,
          ChatMessageEntity,
          FeatureExclusionEntity,
          SystemLogEntity,
          RecordLockEntity,
        ],
        autoLoadEntities: true,
        synchronize: config.get<string>('NODE_ENV') !== 'production',
        logging: config.get<string>('NODE_ENV') !== 'production',
      }),
    }),

    AuthModule,
    RolesModule,
    UsersModule,
    BanksModule,
    BranchesModule,
    CustomersModule,
    MakerCheckerModule,
    NumberRangeModule,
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
    AccountProductsModule,
    CustomFieldsModule,
    LoansModule,
    TicketsModule,
    ChatModule,
    NotificationsModule,
    UploadsModule,
    RealtimeModule,
    SystemLogsModule,
    RecordLockModule,
    ReportsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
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
    // name, or "System" when the actor is a Super Admin and the viewer
    // isn't platform-tier). See audit-identity.interceptor.ts /
    // audit-identity.util.ts.
    { provide: APP_INTERCEPTOR, useClass: AuditIdentityInterceptor },
    // Global safety net — every otherwise-unlogged 500 (and a short list of
    // noteworthy 4xx) lands in System Logs with a real stack trace and
    // tenant/user context. See system-log-exception.filter.ts.
    { provide: APP_FILTER, useClass: SystemLogExceptionFilter },
  ],
})
export class AppModule {}
