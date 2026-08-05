import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  BankSubscriptionEntity,
  ReminderStage,
} from './entities/bank-subscription.entity';
import {
  addBillingCycleMonths,
  BankSubscriptionService,
} from './bank-subscription.service';
import { UserEntity } from '../users/entities/user.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { getErrorMessage } from '../../common/utils/error-handler.util';

/**
 * DUE-DATE PAYMENT REMINDERS
 *
 * This app has no invoicing or payment-collection system — there is no
 * "mark this subscription as paid" step anywhere. What this service does
 * is narrower and honest about that: on a recurring sweep (see
 * BanksModule's setInterval wiring, same pattern as ChatModule/
 * NotificationsModule's retention sweeps), it nudges each bank's own
 * Bank Admins and Branch Managers as `nextBillingDate` approaches, then
 * rolls the date forward once the DUE_TODAY reminder fires. That's a
 * recurring reminder cadence, not accounts-receivable bookkeeping — if a
 * real payment gateway/invoicing flow is ever built, this is the piece
 * that would need replacing with a genuine "was this paid" check.
 *
 * DRAFT banks (never deployed — see BankDeploymentStatus) are skipped:
 * they have no real banking activity yet, so a billing reminder for one
 * would be premature.
 */
@Injectable()
export class BillingReminderService {
  private readonly logger = new Logger(BillingReminderService.name);

  constructor(
    @InjectRepository(BankSubscriptionEntity)
    private readonly subscriptionRepo: Repository<BankSubscriptionEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly notificationsService: NotificationsService,
    private readonly bankSubscriptionService: BankSubscriptionService,
  ) {}

  async sendDueReminders(): Promise<void> {
    const subscriptions = await this.subscriptionRepo.find({
      relations: ['bank', 'plan'],
    });
    const now = new Date();

    for (const sub of subscriptions) {
      try {
        if (!sub.bank || sub.bank.deploymentStatus !== 'ACTIVE') continue;

        const stage = this.determineStage(sub.nextBillingDate, now);
        if (!stage) continue;

        // Every stage fires once — except OVERDUE, which keeps nudging
        // once per calendar day until the plan/cycle is changed (the only
        // way this app has to "resolve" an overdue reminder today, absent
        // a real payment-tracking flow).
        const sentToday =
          sub.lastReminderSentAt &&
          this.isSameCalendarDay(sub.lastReminderSentAt, now);
        if (stage !== 'OVERDUE' && sub.lastReminderStage === stage) continue;
        if (stage === 'OVERDUE' && sentToday) continue;

        await this.notifyManagers(sub, stage);

        sub.lastReminderStage = stage;
        sub.lastReminderSentAt = now;

        if (stage === 'DUE_TODAY') {
          sub.nextBillingDate = addBillingCycleMonths(
            sub.nextBillingDate,
            sub.billingCycle,
          );
          sub.lastReminderStage = null; // let the new cycle's T-7/T-1/DUE_TODAY sequence fire again

          // Re-pick the promotion fresh for the new cycle rather than
          // carrying the old snapshot forward — a promotion's validity
          // window may have lapsed since the last cycle started (validity
          // is now mandatory on every promotion, see PromotionEntity), or
          // a better-matching one may have started since. Never re-reads
          // the plan catalog itself here — only the discount is re-picked,
          // using the subscription's own already-snapshotted base price
          // (a renewal is not a plan change).
          const promotionSnapshot =
            await this.bankSubscriptionService.resolvePromotionSnapshot(
              sub,
              sub.billingCycle,
            );
          Object.assign(sub, promotionSnapshot);
        }

        await this.subscriptionRepo.save(sub);
      } catch (error) {
        // One bank's failure (e.g. a transient notify() issue) must never
        // block the sweep from processing every other bank.
        this.logger.error(
          `[BILLING_REMINDER_ERROR] bank ${sub.bankId}: ${getErrorMessage(error)}`,
        );
      }
    }
  }

  private determineStage(
    nextBillingDate: Date,
    now: Date,
  ): ReminderStage | null {
    const daysUntilDue = this.calendarDayDiff(nextBillingDate, now);
    if (daysUntilDue < 0) return 'OVERDUE';
    if (daysUntilDue === 0) return 'DUE_TODAY';
    if (daysUntilDue === 1) return 'T_MINUS_1';
    if (daysUntilDue === 7) return 'T_MINUS_7';
    return null;
  }

  /** Whole calendar days between two dates, ignoring time-of-day — so a
   * due date of "today at 00:00" and "now" at any hour both read as 0. */
  private calendarDayDiff(target: Date, from: Date): number {
    const t = new Date(
      target.getFullYear(),
      target.getMonth(),
      target.getDate(),
    );
    const f = new Date(from.getFullYear(), from.getMonth(), from.getDate());
    return Math.round((t.getTime() - f.getTime()) / (24 * 60 * 60 * 1000));
  }

  private isSameCalendarDay(a: Date, b: Date): boolean {
    return this.calendarDayDiff(a, b) === 0;
  }

  private async notifyManagers(
    sub: BankSubscriptionEntity,
    stage: ReminderStage,
  ): Promise<void> {
    // "Managers" here means bank-level staff (branchId null — Bank Admin's
    // tier) OR anyone carrying the `hierarchy.managerTier` matrix flag
    // (Branch Manager's seeded default; any bank-custom role can opt in) —
    // not a hardcoded [BANK_ADMIN, BRANCH_MANAGER] slug list.
    const managers = await this.userRepo
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.role', 'role')
      .where('user.bankId = :bankId', { bankId: sub.bankId })
      .andWhere('user.isActive = true')
      .andWhere(
        `(user.branchId IS NULL OR (role.permissions->'hierarchy'->>'managerTier') = 'true')`,
      )
      .getMany();
    if (managers.length === 0) {
      this.logger.warn(
        `[BILLING_REMINDER] bank ${sub.bankId} has no active Bank Admin/Branch Manager to notify (stage ${stage}).`,
      );
      return;
    }

    const { title, message } = this.composeMessage(sub, stage);
    for (const manager of managers) {
      await this.notificationsService.notify(manager.id, {
        type: 'BILLING_REMINDER',
        title,
        message,
        link: `/banks/${sub.bankId}?tab=subscription`,
      });
    }
  }

  private composeMessage(
    sub: BankSubscriptionEntity,
    stage: ReminderStage,
  ): { title: string; message: string } {
    const bankName = sub.bank?.name ?? 'Your institution';
    const planName = sub.plan?.name ?? 'your plan';
    const dueDate = sub.nextBillingDate.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

    switch (stage) {
      case 'T_MINUS_7':
        return {
          title: 'Upcoming subscription payment',
          message: `${bankName}'s ${planName} subscription payment is due in 7 days, on ${dueDate}. Please arrange payment with the platform team ahead of the due date.`,
        };
      case 'T_MINUS_1':
        return {
          title: 'Subscription payment due tomorrow',
          message: `${bankName}'s ${planName} subscription payment is due tomorrow (${dueDate}).`,
        };
      case 'DUE_TODAY':
        return {
          title: 'Subscription payment due today',
          message: `${bankName}'s ${planName} subscription payment is due today (${dueDate}). Please contact the platform team to complete payment.`,
        };
      case 'OVERDUE':
        return {
          title: 'Subscription payment overdue',
          message: `${bankName}'s ${planName} subscription payment was due on ${dueDate} and is now overdue. Please arrange payment as soon as possible.`,
        };
    }
  }
}
