import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SessionEntity } from '../auth/session/entities/session.entity';
import { JournalService } from '../general-ledger/journal.service';
import { AuditService } from '../audit/audit.service';
import { UserEntity } from '../users/entities/user.entity';
import {
  financialYearStart,
  parseDateOnly,
  toDateOnly,
} from '../../common/business-date/business-clock';
import {
  canSwitchWorkingDate,
  effectiveWorkingDate,
} from '../../common/business-date/working-date.policy';
import {
  CodedBadRequestException,
  CodedForbiddenException,
} from '../../common/utils/coded-exception.util';
import { codedMessage } from '../../common/utils/coded-message.util';

/** Why the earliest allowed date is what it is — shown to the user. */
export type WorkingDateFloorReason = 'PREVIOUS_YEAR' | 'BOOKS_CLOSED' | 'BOOKS_OPENED';

export interface WorkingDateState {
  /** The past date in force for this sign-in, or null = today. */
  workingDate: string | null;
  today: string;
  canSwitch: boolean;
  minDate: string;
  maxDate: string;
  minReason: WorkingDateFloorReason;
  lockedUpTo: string | null;
}

/**
 * Switching a branch sign-in to a past working day.
 *
 * The limits, all enforced here (the portal's date picker only mirrors them):
 *  - never a future date — the books record what has already happened;
 *  - never inside closed books — once a year is closed, an entry in it would
 *    change figures that were signed off; reopen the period first;
 *  - never before the society's opening balances;
 *  - and no further back than the start of the previous financial year,
 *    which covers the case this exists for (a year-end missed) without
 *    letting anyone quietly rewrite years-old history.
 *
 * The date lives on the SESSION, so it ends with the sign-in, and every
 * switch is written to the user's access log.
 */
@Injectable()
export class WorkingDateService {
  private readonly logger = new Logger(WorkingDateService.name);

  constructor(
    @InjectRepository(SessionEntity)
    private readonly sessions: Repository<SessionEntity>,
    private readonly journal: JournalService,
    private readonly audit: AuditService,
  ) {}

  async state(user: UserEntity): Promise<WorkingDateState> {
    const today = toDateOnly(new Date());
    const thisYear = financialYearStart(new Date());
    const prevYearStart = financialYearStart(
      new Date(thisYear.getFullYear(), thisYear.getMonth(), thisYear.getDate() - 1),
    );
    let minDate = toDateOnly(prevYearStart);
    let minReason: WorkingDateFloorReason = 'PREVIOUS_YEAR';
    let lockedUpTo: string | null = null;

    if (user.bankId) {
      lockedUpTo = await this.journal.lockedUpTo(user.bankId);
      if (lockedUpTo) {
        const d = parseDateOnly(lockedUpTo)!;
        d.setDate(d.getDate() + 1);
        const dayAfter = toDateOnly(d);
        if (dayAfter > minDate) {
          minDate = dayAfter;
          minReason = 'BOOKS_CLOSED';
        }
      }
      const opened = await this.journal.openingDate(user.bankId);
      if (opened && opened >= minDate) {
        minDate = opened;
        minReason = 'BOOKS_OPENED';
      }
    }
    if (minDate > today) minDate = today;

    return {
      workingDate: effectiveWorkingDate(user),
      today,
      canSwitch: canSwitchWorkingDate(user),
      minDate,
      maxDate: today,
      minReason,
      lockedUpTo,
    };
  }

  async set(user: UserEntity, date: string | null, ip: string, ua: string) {
    if (!canSwitchWorkingDate(user)) {
      throw new CodedForbiddenException(
        'WORKING_DATE.NOT_ALLOWED',
        'Only branch staff whose role allows it can work on a past date.',
      );
    }
    const sessionId: string | undefined = (user as any).sessionId;
    if (!sessionId) {
      throw new CodedForbiddenException(
        'WORKING_DATE.NO_SESSION',
        'Sign in again to change the working date.',
      );
    }

    const bounds = await this.state(user);
    let next: string | null = date ?? null;
    if (next !== null) {
      if (!parseDateOnly(next)) {
        throw new CodedBadRequestException('WORKING_DATE.INVALID', 'That is not a valid date.');
      }
      if (next > bounds.today) {
        throw new CodedBadRequestException(
          'WORKING_DATE.FUTURE_NOT_ALLOWED',
          'You cannot work on a future date.',
          { date: next, today: bounds.today },
        );
      }
      if (next < bounds.minDate) {
        const code =
          bounds.minReason === 'BOOKS_CLOSED'
            ? 'WORKING_DATE.BOOKS_CLOSED'
            : bounds.minReason === 'BOOKS_OPENED'
              ? 'WORKING_DATE.BEFORE_OPENING'
              : 'WORKING_DATE.TOO_FAR_BACK';
        throw new CodedBadRequestException(
          code,
          `The earliest date you can work on is ${bounds.minDate}.`,
          { date: next, minDate: bounds.minDate, lockedUpTo: bounds.lockedUpTo ?? '' },
        );
      }
      if (next === bounds.today) next = null;
    }

    const previous = effectiveWorkingDate(user);
    await this.sessions.update({ id: sessionId, userId: user.id }, { workingDate: next });
    (user as any).workingDate = next;

    if (previous !== next) {
      const event = next
        ? `Switched working date to ${next} (entries will be dated that day)`
        : `Returned to the current date${previous ? ` from ${previous}` : ''}`;
      try {
        await this.audit.createLog(user.id, event, ip, ua);
      } catch (e) {
        this.logger.warn(`Could not write working-date audit log: ${(e as Error).message}`);
      }
      this.logger.log(`[WORKING_DATE] ${user.email}: ${previous ?? 'today'} -> ${next ?? 'today'}`);
    }

    return {
      ...codedMessage(
        next ? 'WORKING_DATE.SWITCHED' : 'WORKING_DATE.RESET',
        next ? `You are now working on ${next}.` : 'You are back on the current date.',
        { date: next ?? '' },
      ),
      data: { ...bounds, workingDate: next },
    };
  }
}
