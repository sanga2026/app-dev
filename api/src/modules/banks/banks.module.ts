import { PlatformPaymentsService } from './payments/platform-payments.service';
import { PlatformPaymentsController } from './payments/platform-payments.controller';
import { PaymentOrderEntity } from './payments/payment-order.entity';
import { OnlinePaymentService } from './payments/online-payment.service';
import { OnlinePaymentsController, PaymentWebhooksController } from './payments/online-payments.controller';
import { PlanLimitsService } from '../../common/billing/plan-limits.service';
import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BankEntity } from './entities/bank.entity';
import { BankSubscriptionEntity } from './entities/bank-subscription.entity';
import { SubscriptionPaymentEntity } from './entities/subscription-payment.entity';
import { SubscriptionPlanEntity } from './entities/subscription-plan.entity';
import { PromotionEntity } from './entities/promotion.entity';
import { UsageLogEntity } from './entities/usage-log.entity';
import { BillingReminderRunEntity } from './entities/billing-reminder-run.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { BranchSubscriptionEntity } from '../branches/entities/branch-subscription.entity';
import { UserEntity } from '../users/entities/user.entity';
import { AccountProductEntity } from '../account-products/entities/account-product.entity';
import { BankProductEntity } from '../bank-products/entities/bank-product.entity';
import { NumberRangeEntity } from '../number-ranges/entities/number-range.entity';
import { RoleEntity } from '../access-control/entities/role.entity';
import { BanksService } from './banks.service';
import { BankSubscriptionService } from './bank-subscription.service';
import { SubscriptionPlansService } from './subscription-plan.service';
import { PromotionsService } from './promotion.service';
import { BillingReminderService } from './billing-reminder.service';
import { BanksController } from './banks.controller';
import { SubscriptionPlansController } from './subscription-plan.controller';
import { PromotionsController } from './promotion.controller';
import { UsersModule } from '../users/users.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RecordLockModule } from '../record-locks/record-lock.module';
import { GlobalSettingsModule } from '../global-settings/global-settings.module';
import { NumberRangeModule } from '../number-ranges/number-range.module';
import { ReferenceDataModule } from '../reference-data/reference-data.module';

// BillingReminderService now schedules itself via the same
// SchedulerRegistry/dynamic-CronJob infrastructure InterestCreditingService/
// DepositRenewalService use (see that service's own class comment) —
// ScheduleModule.forRoot() is already global (registered once in
// app.module.ts), so SchedulerRegistry is available for injection with no
// further wiring here. The module itself no longer owns any timer directly
// — it previously ran a plain setInterval sweep here, which this migration
// replaced.
import { SubscriptionBillEntity } from './entities/subscription-bill.entity';
import { SubscriptionBillingService } from './subscription-billing.service';

@Module({
  imports: [
    ReferenceDataModule,
    TypeOrmModule.forFeature([PaymentOrderEntity, 
      BankEntity,
      BankSubscriptionEntity,
      SubscriptionPaymentEntity,
      SubscriptionPlanEntity,
      PromotionEntity,
      UsageLogEntity,
      BillingReminderRunEntity,
      SubscriptionBillEntity,
      BranchEntity,
      BranchSubscriptionEntity,
      UserEntity,
      AccountProductEntity,
      BankProductEntity,
      NumberRangeEntity,
      RoleEntity,
    ]),
    forwardRef(() => UsersModule),
    forwardRef(() => NumberRangeModule),
    NotificationsModule,
    RecordLockModule,
    GlobalSettingsModule,
  ],
  controllers: [OnlinePaymentsController, PaymentWebhooksController, PlatformPaymentsController, 
    BanksController,
    SubscriptionPlansController,
    PromotionsController,
  ],
  providers: [OnlinePaymentService, PlatformPaymentsService, 
    BanksService,
    BankSubscriptionService,
    PlanLimitsService,
    SubscriptionPlansService,
    PromotionsService,
    BillingReminderService,
    SubscriptionBillingService,
  ],
  exports: [
    SubscriptionBillingService,
    BanksService,
    BankSubscriptionService,
    SubscriptionPlansService,
    PromotionsService,
  ],
})
export class BanksModule {}
