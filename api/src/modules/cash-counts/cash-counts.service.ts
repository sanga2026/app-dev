import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { CodedBadRequestException, CodedForbiddenException } from '../../common/utils/coded-exception.util';
import { BusinessClock } from '../../common/business-date/business-clock';
import { CashBankService } from '../general-ledger/cash-bank.service';
import { CashCountEntity } from './entities/cash-count.entity';
import { CreateCashCountDto, ListCashCountsQuery } from './dto/cash-count.dto';
import { CASH_DENOMINATIONS, MAX_PIECES } from './cash-denominations';

/**
 * Day-end cash count: staff count the drawer note by note and the app
 * compares it with the Cash in Hand ledger balance.
 *
 * A count never posts anything. A shortage or excess is a fact for the
 * manager to act on (find the slip, or raise a voucher), not something the
 * app should book by itself.
 */
@Injectable()
export class CashCountsService {
  private readonly logger = new Logger(CashCountsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly cashBank: CashBankService,
  ) {}

  /** The branch a call is about: branch staff always get their own; others must name one. */
  private branchFor(user: UserEntity, bankId: string, requested?: string | null): string {
    TenantScope.assertBankAccess(user, bankId, "this bank's cash");
    const branchId = TenantScope.resolveBranchScope(user, requested ?? null);
    if (!branchId) {
      throw new CodedBadRequestException('CASH_COUNT.BRANCH_REQUIRED', 'Choose the branch whose cash you are counting.');
    }
    TenantScope.assertBranchAccess(user, bankId, branchId, "this branch's cash");
    return branchId;
  }

  /** What the count sheet needs to open: the denominations, the book balance now, and today's last count. */
  async today(bankId: string, user: UserEntity, requestedBranch?: string) {
    const branchId = this.branchFor(user, bankId, requestedBranch);
    const bookBalance = await this.cashBank.cashInHand(bankId, branchId);
    const countDate = BusinessClock.today();
    const last = await this.dataSource.getRepository(CashCountEntity).findOne({
      where: { bankId, branchId, countDate },
      order: { createdAt: 'DESC' },
    });
    return {
      success: true,
      data: { branchId, countDate, bookBalance, denominations: CASH_DENOMINATIONS, lastCount: last ? this.present(last) : null },
    };
  }

  /** Save a count. The total is worked out here from the pieces, never taken from the client. */
  async create(bankId: string, user: UserEntity, dto: CreateCashCountDto) {
    if (TenantScope.isPlatformUser(user)) {
      throw new CodedForbiddenException('CASH_COUNT.PLATFORM_READ_ONLY', 'Platform users can view cash counts but cannot record them.');
    }
    const branchId = this.branchFor(user, bankId, dto.branchId);

    const known = new Map(CASH_DENOMINATIONS.map((d) => [d.key, d.value]));
    const pieces: Record<string, number> = {};
    let total = 0; // whole rupees: every denomination is a whole number, so this is exact
    for (const [key, raw] of Object.entries(dto.denominations ?? {})) {
      const value = known.get(key);
      const n = Number(raw);
      if (value === undefined || !Number.isInteger(n) || n < 0 || n > MAX_PIECES) {
        throw new CodedBadRequestException('CASH_COUNT.BAD_PIECES', 'Each note and coin count must be a whole number from 0 upwards.', { key });
      }
      if (n > 0) { pieces[key] = n; total += n * value; }
    }
    if (total === 0) {
      throw new CodedBadRequestException('CASH_COUNT.EMPTY', 'Enter how many of each note and coin are in the drawer before saving.');
    }

    // Read the book balance and save in one go, so the difference matches what was on screen.
    const bookBalance = await this.cashBank.cashInHand(bankId, branchId);
    const difference = Number((total - bookBalance).toFixed(2));
    const repo = this.dataSource.getRepository(CashCountEntity);
    const row = await repo.save(repo.create({
      bankId,
      branchId,
      countDate: BusinessClock.today(),
      denominations: pieces,
      countedTotal: total.toFixed(2),
      bookBalance: bookBalance.toFixed(2),
      difference: difference.toFixed(2),
      note: dto.note?.trim() || null,
      countedBy: user.id,
      countedByName: [user.firstName, user.lastName].filter(Boolean).join(' ') || null,
    }));
    if (difference !== 0) {
      this.logger.warn(`Cash count ${row.id} branch ${branchId}: counted ${total} vs book ${bookBalance} (${difference > 0 ? 'excess' : 'short'} ${Math.abs(difference)})`);
    }
    return { success: true, data: this.present(row) };
  }

  /** Earlier counts for the branch, newest first, paged. */
  async list(bankId: string, user: UserEntity, query: ListCashCountsQuery) {
    const branchId = this.branchFor(user, bankId, query.branchId);
    const limit = query.limit ?? 10;
    const offset = query.offset ?? 0;
    const [rows, total] = await this.dataSource.getRepository(CashCountEntity).findAndCount({
      where: { bankId, branchId },
      order: { countDate: 'DESC', createdAt: 'DESC' },
      take: limit,
      skip: offset,
    });
    return { success: true, data: { items: rows.map((r) => this.present(r)), total, limit, offset } };
  }

  private present(r: CashCountEntity) {
    return {
      id: r.id,
      branchId: r.branchId,
      countDate: r.countDate,
      denominations: r.denominations,
      countedTotal: Number(r.countedTotal),
      bookBalance: Number(r.bookBalance),
      difference: Number(r.difference),
      note: r.note,
      countedBy: r.countedBy,
      countedByName: r.countedByName,
      createdAt: r.createdAt,
    };
  }
}
