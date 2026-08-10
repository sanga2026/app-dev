import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { CurrencyEntity } from './entities/currency.entity';
import { CreateCurrencyDto, UpdateCurrencyDto } from './dto/currency.dto';
import { PlatformLanguageService } from '../platform-languages/platform-language.service';
import { AccountEntity } from '../accounting/entities/account.entity';
import { AccountProductEntity } from '../account-products/entities/account-product.entity';
import { BankProductEntity } from '../bank-products/entities/bank-product.entity';
import { BankEntity } from '../banks/entities/bank.entity';

@Injectable()
export class CurrenciesService {
  constructor(
    @InjectRepository(CurrencyEntity)
    private readonly repo: Repository<CurrencyEntity>,
    private readonly platformLanguageService: PlatformLanguageService,
    private readonly dataSource: DataSource,
  ) {}

  private async assertHasDefaultLanguageLabel(labels: Record<string, string>) {
    const def = await this.platformLanguageService.getDefault();
    const label = labels?.[def.code]?.trim();
    if (!label) {
      throw new BadRequestException(
        `A name for the platform's default language (${def.name}) is required.`,
      );
    }
  }

  findAll(activeOnly = false): Promise<CurrencyEntity[]> {
    return this.repo.find({
      where: activeOnly ? { isActive: true } : {},
      // Alphabetical by ISO code — deterministic regardless of which
      // language's name the viewer currently has (a name-based sort would
      // reorder as the labels map grows, which "code" never does).
      order: { code: 'ASC' },
      // Defensive cap — ISO 4217 currencies have a hard real-world ceiling of
      // ~180; this guards against pathological growth, not a paginated UI.
      take: 300,
    });
  }

  async findOne(code: string): Promise<CurrencyEntity> {
    const currency = await this.repo.findOne({
      where: { code: code.toUpperCase() },
    });
    if (!currency) throw new NotFoundException(`Currency '${code}' not found.`);
    return currency;
  }

  async create(dto: CreateCurrencyDto): Promise<CurrencyEntity> {
    const existing = await this.repo.findOne({
      where: { code: dto.code.toUpperCase() },
    });
    if (existing)
      throw new ConflictException(`Currency '${dto.code}' already exists.`);
    await this.assertHasDefaultLanguageLabel(dto.labels);
    const currency = this.repo.create({ ...dto, code: dto.code.toUpperCase() });
    return this.repo.save(currency);
  }

  async update(code: string, dto: UpdateCurrencyDto): Promise<CurrencyEntity> {
    const currency = await this.findOne(code);
    // Merge, don't replace — a caller editing just one language's name
    // (e.g. only English) must not silently wipe every other language's
    // name already saved on this currency.
    const mergedLabels = dto.labels
      ? { ...currency.labels, ...dto.labels }
      : currency.labels;
    if (dto.labels) await this.assertHasDefaultLanguageLabel(mergedLabels);
    Object.assign(currency, dto, { labels: mergedLabels });
    return this.repo.save(currency);
  }

  /**
   * Removes ONE language's name from a currency, leaving every other
   * language untouched — the delete-side counterpart to update()'s merge
   * semantics. Blocked for the platform's default language: every currency
   * must always resolve to *something* for a viewer whose own language has
   * no name yet, and that fallback is only safe if the default language's
   * own name can never be removed out from under it.
   */
  async removeLabel(code: string, langCode: string): Promise<CurrencyEntity> {
    const currency = await this.findOne(code);
    const def = await this.platformLanguageService.getDefault();
    if (langCode === def.code) {
      throw new BadRequestException(
        `Cannot remove the platform's default language (${def.name}) — every currency must keep at least this one name.`,
      );
    }
    if (!(langCode in currency.labels)) {
      throw new NotFoundException(`This currency has no name for language '${langCode}'.`);
    }
    const { [langCode]: _removed, ...remaining } = currency.labels;
    currency.labels = remaining;
    return this.repo.save(currency);
  }

  async toggleStatus(code: string): Promise<CurrencyEntity> {
    const currency = await this.findOne(code);
    currency.isActive = !currency.isActive;
    return this.repo.save(currency);
  }

  async remove(code: string): Promise<{ message: string }> {
    const currency = await this.findOne(code);
    // No DB-level FK exists — `currency` is a bare char(3) column on
    // Accounts/AccountProducts/BankProducts/Banks, never a real relation
    // (avoids a circular-import mess registering 4 modules here). Without
    // this check, deleting an in-use currency silently orphans every row
    // still holding that code — no crash, just a code nothing can resolve
    // a name/symbol for anymore. Same referential-integrity-guard pattern
    // as every other parent-delete in the app.
    const [accountCount, accountProductCount, bankProductCount, bankCount] =
      await Promise.all([
        this.dataSource
          .getRepository(AccountEntity)
          .count({ where: { currency: currency.code } }),
        this.dataSource
          .getRepository(AccountProductEntity)
          .count({ where: { currency: currency.code } }),
        this.dataSource
          .getRepository(BankProductEntity)
          .count({ where: { currency: currency.code } }),
        this.dataSource
          .getRepository(BankEntity)
          .count({ where: { baseCurrency: currency.code } }),
      ]);
    const totalInUse =
      accountCount + accountProductCount + bankProductCount + bankCount;
    if (totalInUse > 0) {
      throw new ConflictException(
        `Cannot delete currency '${code}' — it is still referenced by ${totalInUse} record(s) (accounts, products, or banks). Deactivate it instead if it shouldn't be offered anymore.`,
      );
    }
    await this.repo.remove(currency);
    return { message: `Currency '${code}' deleted.` };
  }
}
