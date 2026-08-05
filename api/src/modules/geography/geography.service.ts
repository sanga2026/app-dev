import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CountryEntity } from './entities/country.entity';
import { StateEntity } from './entities/state.entity';
import { TownEntity } from './entities/town.entity';
import { VillageEntity } from './entities/village.entity';
import {
  CreateCountryDto,
  UpdateCountryDto,
  CreateStateDto,
  UpdateStateDto,
  CreateTownDto,
  UpdateTownDto,
  CreateVillageDto,
  UpdateVillageDto,
} from './dto/geography.dto';

@Injectable()
export class GeographyService {
  constructor(
    @InjectRepository(CountryEntity)
    private readonly countryRepo: Repository<CountryEntity>,
    @InjectRepository(StateEntity)
    private readonly stateRepo: Repository<StateEntity>,
    @InjectRepository(TownEntity)
    private readonly townRepo: Repository<TownEntity>,
    @InjectRepository(VillageEntity)
    private readonly villageRepo: Repository<VillageEntity>,
  ) {}

  // ─── COUNTRIES ───────────────────────────────────────────────────────────────

  findAllCountries(activeOnly = false): Promise<CountryEntity[]> {
    return this.countryRepo.find({
      where: activeOnly ? { isActive: true } : {},
      order: { name: 'ASC' },
      // Defensive cap — countries is a bounded reference list (real-world
      // ceiling ~250), not a transactional table; just guards against
      // pathological growth.
      take: 300,
    });
  }

  async findCountry(code: string): Promise<CountryEntity> {
    const country = await this.countryRepo.findOne({
      where: { code: code.toUpperCase() },
    });
    if (!country) throw new NotFoundException(`Country '${code}' not found.`);
    return country;
  }

  async createCountry(dto: CreateCountryDto): Promise<CountryEntity> {
    const exists = await this.countryRepo.findOne({
      where: { code: dto.code.toUpperCase() },
    });
    if (exists)
      throw new ConflictException(`Country '${dto.code}' already exists.`);
    return this.countryRepo.save(
      this.countryRepo.create({ ...dto, code: dto.code.toUpperCase() }),
    );
  }

  async updateCountry(
    code: string,
    dto: UpdateCountryDto,
  ): Promise<CountryEntity> {
    const country = await this.findCountry(code);
    Object.assign(country, dto);
    return this.countryRepo.save(country);
  }

  // ─── STATES ──────────────────────────────────────────────────────────────────

  async findStates(
    countryCode: string,
    activeOnly = false,
  ): Promise<StateEntity[]> {
    await this.findCountry(countryCode); // validates country exists
    return this.stateRepo.find({
      where: {
        countryCode: countryCode.toUpperCase(),
        ...(activeOnly ? { isActive: true } : {}),
      },
      order: { name: 'ASC' },
      // Defensive cap — states within a single country is a bounded
      // reference list, not a transactional table; just guards against
      // pathological growth.
      take: 200,
    });
  }

  async findState(id: string): Promise<StateEntity> {
    const state = await this.stateRepo.findOne({ where: { id } });
    if (!state) throw new NotFoundException(`State '${id}' not found.`);
    return state;
  }

  async createState(
    countryCode: string,
    dto: CreateStateDto,
  ): Promise<StateEntity> {
    await this.findCountry(countryCode);
    return this.stateRepo.save(
      this.stateRepo.create({ ...dto, countryCode: countryCode.toUpperCase() }),
    );
  }

  async updateState(id: string, dto: UpdateStateDto): Promise<StateEntity> {
    const state = await this.findState(id);
    Object.assign(state, dto);
    return this.stateRepo.save(state);
  }

  // ─── TOWNS ───────────────────────────────────────────────────────────────────

  async findTowns(stateId: string, activeOnly = false): Promise<TownEntity[]> {
    await this.findState(stateId);
    return this.townRepo.find({
      where: { stateId, ...(activeOnly ? { isActive: true } : {}) },
      order: { name: 'ASC' },
      // Defensive cap — towns within a single state is a bounded reference
      // list (could run into the low thousands for a populous state), not a
      // transactional table; just guards against pathological growth.
      take: 3000,
    });
  }

  async findTown(id: string): Promise<TownEntity> {
    const town = await this.townRepo.findOne({ where: { id } });
    if (!town) throw new NotFoundException(`Town '${id}' not found.`);
    return town;
  }

  async createTown(stateId: string, dto: CreateTownDto): Promise<TownEntity> {
    await this.findState(stateId);
    return this.townRepo.save(this.townRepo.create({ ...dto, stateId }));
  }

  async updateTown(id: string, dto: UpdateTownDto): Promise<TownEntity> {
    const town = await this.findTown(id);
    Object.assign(town, dto);
    return this.townRepo.save(town);
  }

  // ─── VILLAGES ────────────────────────────────────────────────────────────────

  async findVillages(
    townId: string,
    activeOnly = false,
  ): Promise<VillageEntity[]> {
    await this.findTown(townId);
    return this.villageRepo.find({
      where: { townId, ...(activeOnly ? { isActive: true } : {}) },
      order: { name: 'ASC' },
      // Defensive cap — villages within a single town is a bounded reference
      // list (realistically dozens to a few hundred), not a transactional
      // table; just guards against pathological growth.
      take: 1000,
    });
  }

  async findVillage(id: string): Promise<VillageEntity> {
    const village = await this.villageRepo.findOne({ where: { id } });
    if (!village) throw new NotFoundException(`Village '${id}' not found.`);
    return village;
  }

  async createVillage(
    townId: string,
    dto: CreateVillageDto,
  ): Promise<VillageEntity> {
    await this.findTown(townId);
    return this.villageRepo.save(this.villageRepo.create({ ...dto, townId }));
  }

  async updateVillage(
    id: string,
    dto: UpdateVillageDto,
  ): Promise<VillageEntity> {
    const village = await this.findVillage(id);
    Object.assign(village, dto);
    return this.villageRepo.save(village);
  }

  // Every level below used to have `onDelete: 'CASCADE'` on its parent FK —
  // deleting a Country would silently wipe every State → Town → Village
  // beneath it with no warning and no count of what was lost. That's the one
  // entity family in this app that had the OPPOSITE problem from everywhere
  // else (silent mass deletion instead of a blocked delete) — now brought in
  // line: the FK is RESTRICT, and each level is checked explicitly first so
  // the caller gets an actual count instead of an opaque DB error.

  async removeCountry(code: string) {
    const country = await this.findCountry(code);
    const stateCount = await this.stateRepo.count({
      where: { countryCode: country.code },
    });
    if (stateCount > 0) {
      throw new ConflictException(
        `Cannot delete '${code}' — ${stateCount} state(s) exist under it. Delete those first.`,
      );
    }
    await this.countryRepo.remove(country);
    return { message: `Country '${code}' deleted.` };
  }

  async removeState(id: string) {
    const state = await this.findState(id);
    const townCount = await this.townRepo.count({
      where: { stateId: state.id },
    });
    if (townCount > 0) {
      throw new ConflictException(
        `Cannot delete this state — ${townCount} town(s) exist under it. Delete those first.`,
      );
    }
    await this.stateRepo.remove(state);
    return { message: `State '${id}' deleted.` };
  }

  async removeTown(id: string) {
    const town = await this.findTown(id);
    const villageCount = await this.villageRepo.count({
      where: { townId: town.id },
    });
    if (villageCount > 0) {
      throw new ConflictException(
        `Cannot delete this town — ${villageCount} village(s) exist under it. Delete those first.`,
      );
    }
    await this.townRepo.remove(town);
    return { message: `Town '${id}' deleted.` };
  }

  async removeVillage(id: string) {
    const village = await this.findVillage(id);
    await this.villageRepo.remove(village);
    return { message: `Village '${id}' deleted.` };
  }
}
