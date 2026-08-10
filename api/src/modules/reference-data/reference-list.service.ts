import {
  Injectable,
  NotFoundException,
  ConflictException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  ReferenceListEntryEntity,
  ReferenceListKey,
} from './entities/reference-list-entry.entity';
import { UserEntity } from '../users/entities/user.entity';
import { TicketEntity } from '../tickets/entities/ticket.entity';
import { BankEntity } from '../banks/entities/bank.entity';
import { CustomerEntity } from '../customers/entities/customer.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { PlatformLanguageService } from '../platform-languages/platform-language.service';
import {
  CreateReferenceListEntryDto,
  UpdateReferenceListEntryDto,
} from './dto/reference-list-entry.dto';

// Which real table+column a list backs, and how to count live rows still
// using a given value before letting an admin delete it — the same
// referential-integrity pre-check used everywhere else in this app before a
// parent delete (see e.g. BranchesService.remove()), just table-driven here
// since one generic service backs six different lists.
const USAGE_CHECKS: Record<
  ReferenceListKey,
  { repoKey: 'ticket' | 'bank' | 'customer' | 'branch'; column: string }
> = {
  [ReferenceListKey.TICKET_CATEGORY]: { repoKey: 'ticket', column: 'category' },
  [ReferenceListKey.BANK_CATEGORY]: { repoKey: 'bank', column: 'bankCategory' },
  [ReferenceListKey.CUSTOMER_CATEGORY]: {
    repoKey: 'customer',
    column: 'customerCategory',
  },
  [ReferenceListKey.GENDER]: { repoKey: 'customer', column: 'gender' },
  [ReferenceListKey.MARITAL_STATUS]: {
    repoKey: 'customer',
    column: 'maritalStatus',
  },
  [ReferenceListKey.BRANCH_TYPE]: { repoKey: 'branch', column: 'branchType' },
};

@Injectable()
export class ReferenceListService {
  constructor(
    @InjectRepository(ReferenceListEntryEntity)
    private readonly repo: Repository<ReferenceListEntryEntity>,
    @InjectRepository(TicketEntity)
    private readonly ticketRepo: Repository<TicketEntity>,
    @InjectRepository(BankEntity)
    private readonly bankRepo: Repository<BankEntity>,
    @InjectRepository(CustomerEntity)
    private readonly customerRepo: Repository<CustomerEntity>,
    @InjectRepository(BranchEntity)
    private readonly branchRepo: Repository<BranchEntity>,
    private readonly platformLanguageService: PlatformLanguageService,
  ) {}

  /** The label shown in error messages / used for default sorting — the
   * platform's default language's label, falling back to any label present
   * if the default language somehow has no entry for this row yet. */
  private defaultLabel(entry: ReferenceListEntryEntity, defaultCode = 'en'): string {
    return entry.labels[defaultCode] ?? Object.values(entry.labels)[0] ?? entry.value;
  }

  private async assertHasDefaultLanguageLabel(labels: Record<string, string>) {
    const def = await this.platformLanguageService.getDefault();
    const label = labels?.[def.code]?.trim();
    if (!label) {
      throw new BadRequestException(
        `A label for the platform's default language (${def.name}) is required.`,
      );
    }
  }

  private async countUsage(
    listKey: ReferenceListKey,
    value: string,
  ): Promise<number> {
    const check = USAGE_CHECKS[listKey];
    const repo = {
      ticket: this.ticketRepo,
      bank: this.bankRepo,
      customer: this.customerRepo,
      branch: this.branchRepo,
    }[check.repoKey];
    return repo.count({ where: { [check.column]: value } as any });
  }

  /** Public — every logged-in user needs these to render a dropdown. Inactive
   * entries are hidden from new selections but intentionally NOT excluded
   * from `findAll` when `includeInactive` is set, so the admin screen can
   * still show/reactivate them. */
  async findAll(
    listKey: ReferenceListKey,
    includeInactive = false,
  ): Promise<ReferenceListEntryEntity[]> {
    return this.repo.find({
      where: includeInactive ? { listKey } : { listKey, isActive: true },
      order: { displayOrder: 'ASC' },
    });
  }

  async create(
    dto: CreateReferenceListEntryDto,
    user: UserEntity,
  ): Promise<ReferenceListEntryEntity> {
    const existing = await this.repo.findOne({
      where: { listKey: dto.listKey, value: dto.value },
    });
    if (existing) {
      throw new ConflictException(
        `'${dto.value}' already exists in ${dto.listKey}.`,
      );
    }
    await this.assertHasDefaultLanguageLabel(dto.labels);
    const entry = this.repo.create({
      ...dto,
      createdBy: user.id,
      updatedBy: user.id,
    });
    return this.repo.save(entry);
  }

  /**
   * value/listKey are immutable once created (see the entity's doc comment
   * on why renaming the stored value would orphan existing rows) — this is
   * the SOLE enforcement point now that UpdateReferenceListEntryDto accepts
   * both fields at the DTO layer (see that DTO's own doc comment for why).
   */
  async update(
    id: string,
    dto: UpdateReferenceListEntryDto,
    user: UserEntity,
  ): Promise<ReferenceListEntryEntity> {
    const entry = await this.repo.findOne({ where: { id } });
    if (!entry) throw new NotFoundException('Reference list entry not found.');

    const lockedFields = (['listKey', 'value'] as const).filter(
      (field) =>
        (dto as any)[field] !== undefined && (dto as any)[field] !== entry[field],
    );
    if (lockedFields.length > 0) {
      throw new BadRequestException(
        `Security Policy: Permanent operational keys (${lockedFields.join(', ')}) cannot be altered.`,
      );
    }

    // Merge, don't replace — a caller editing just one language's label
    // (e.g. only English) must not silently wipe every other language's
    // label already saved on this entry.
    const mergedLabels = dto.labels
      ? { ...entry.labels, ...dto.labels }
      : entry.labels;
    if (dto.labels) await this.assertHasDefaultLanguageLabel(mergedLabels);
    Object.assign(entry, dto, { labels: mergedLabels });
    entry.updatedBy = user.id;
    return this.repo.save(entry);
  }

  /**
   * Removes ONE language's label from an entry, leaving every other
   * language untouched — the delete-side counterpart to update()'s merge
   * semantics. Blocked for the platform's default language: every entry
   * must always resolve to *something* for a viewer whose own language has
   * no label yet (see defaultLabel()/resolveLabel()'s fallback chain), and
   * that fallback is only ever safe if the default language's own label can
   * never be removed out from under it.
   */
  async removeLabel(
    id: string,
    code: string,
    user: UserEntity,
  ): Promise<ReferenceListEntryEntity> {
    const entry = await this.repo.findOne({ where: { id } });
    if (!entry) throw new NotFoundException('Reference list entry not found.');

    const def = await this.platformLanguageService.getDefault();
    if (code === def.code) {
      throw new BadRequestException(
        `Cannot remove the platform's default language (${def.name}) — every entry must keep at least this one label.`,
      );
    }
    if (!(code in entry.labels)) {
      throw new NotFoundException(`This entry has no label for language '${code}'.`);
    }

    const { [code]: _removed, ...remaining } = entry.labels;
    entry.labels = remaining;
    entry.updatedBy = user.id;
    return this.repo.save(entry);
  }

  async toggleStatus(
    id: string,
    isActive: boolean,
    user: UserEntity,
  ): Promise<ReferenceListEntryEntity> {
    const entry = await this.repo.findOne({ where: { id } });
    if (!entry) throw new NotFoundException('Reference list entry not found.');
    entry.isActive = isActive;
    entry.updatedBy = user.id;
    return this.repo.save(entry);
  }

  async remove(id: string): Promise<{ success: true; message: string }> {
    const entry = await this.repo.findOne({ where: { id } });
    if (!entry) throw new NotFoundException('Reference list entry not found.');

    if (entry.isProtected) {
      throw new ForbiddenException(
        `'${this.defaultLabel(entry)}' is a protected value the platform relies on and cannot be deleted. Deactivate it instead if it shouldn't be offered anymore.`,
      );
    }

    const usageCount = await this.countUsage(entry.listKey, entry.value);
    if (usageCount > 0) {
      throw new ConflictException(
        `Cannot delete '${this.defaultLabel(entry)}' — ${usageCount} existing record(s) still use it. Deactivate it instead if it shouldn't be offered for NEW records anymore.`,
      );
    }

    await this.repo.remove(entry);
    return { success: true, message: `'${this.defaultLabel(entry)}' deleted.` };
  }
}
