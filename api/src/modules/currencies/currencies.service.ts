import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CurrencyEntity } from './entities/currency.entity';
import { CreateCurrencyDto, UpdateCurrencyDto } from './dto/currency.dto';

@Injectable()
export class CurrenciesService {
  constructor(
    @InjectRepository(CurrencyEntity)
    private readonly repo: Repository<CurrencyEntity>,
  ) {}

  findAll(activeOnly = false): Promise<CurrencyEntity[]> {
    return this.repo.find({
      where: activeOnly ? { isActive: true } : {},
      order: { name: 'ASC' },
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
    const currency = this.repo.create({ ...dto, code: dto.code.toUpperCase() });
    return this.repo.save(currency);
  }

  async update(code: string, dto: UpdateCurrencyDto): Promise<CurrencyEntity> {
    const currency = await this.findOne(code);
    Object.assign(currency, dto);
    return this.repo.save(currency);
  }

  async toggleStatus(code: string): Promise<CurrencyEntity> {
    const currency = await this.findOne(code);
    currency.isActive = !currency.isActive;
    return this.repo.save(currency);
  }

  async remove(code: string): Promise<{ message: string }> {
    const currency = await this.findOne(code);
    await this.repo.remove(currency);
    return { message: `Currency '${code}' deleted.` };
  }
}
