import {
  forwardRef,
  Module,
  OnModuleInit,
  OnModuleDestroy,
  Logger,
} from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BankEntity } from './entities/bank.entity';
import { BankSubscriptionEntity } from './entities/bank-subscription.entity';
import { SubscriptionPlanEntity } from './entities/subscription-plan.entity';
import { PromotionEntity } from './entities/promotion.entity';
import { UsageLogEntity } from './entities/usage-log.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { UserEntity } from '../users/entities/user.entity';
import { AccountProductEntity } from '../account-products/entities/account-product.entity';
import { BankProductEntity } from '../bank-products/entities/bank-product.entity';
import { NumberRangeEntity } from '../number-ranges/entities/number-range.entity';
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

// Reminders are calendar-day-sensitive (T-7/T-1/due-today/overdue), not a
// fixed retention window, so this runs far more often than the 6h
// ChatModule/NotificationsModule sweeps — hourly is enough granularity
// for a due-date check while staying cheap (a handful of bank_subscriptions
// rows, not a hot-path query).
const REMINDER_SWEEP_INTERVAL_MS = 60 * 60 * 1000; // 1 hour

@Module({
  imports: [
    TypeOrmModule.forFeature([
      BankEntity,
      BankSubscriptionEntity,
      SubscriptionPlanEntity,
      PromotionEntity,
      UsageLogEntity,
      BranchEntity,
      UserEntity,
      AccountProductEntity,
      BankProductEntity,
      NumberRangeEntity,
    ]),
    forwardRef(() => UsersModule),
    NotificationsModule,
    RecordLockModule,
  ],
  controllers: [
    BanksController,
    SubscriptionPlansController,
    PromotionsController,
  ],
  providers: [
    BanksService,
    BankSubscriptionService,
    SubscriptionPlansService,
    PromotionsService,
    BillingReminderService,
  ],
  exports: [
    BanksService,
    BankSubscriptionService,
    SubscriptionPlansService,
    PromotionsService,
  ],
})
export class BanksModule implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BanksModule.name);
  private sweepTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly billingReminderService: BillingReminderService,
  ) {}

  onModuleInit() {
    setTimeout(() => this.runSweep(), 30_000);
    this.sweepTimer = setInterval(
      () => this.runSweep(),
      REMINDER_SWEEP_INTERVAL_MS,
    );
  }

  onModuleDestroy() {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
  }

  private runSweep() {
    this.billingReminderService.sendDueReminders().catch((err) => {
      this.logger.error(
        `Billing reminder sweep failed: ${err instanceof Error ? err.message : err}`,
      );
    });
  }
}
