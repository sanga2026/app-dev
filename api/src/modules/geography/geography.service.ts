import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Raw, Repository } from 'typeorm';
import { CountryEntity } from './entities/country.entity';
import { StateEntity } from './entities/state.entity';
import { TownEntity } from './entities/town.entity';
import { VillageEntity } from './entities/village.entity';
import { TalukEntity } from './entities/taluk.entity';
import { codedMessage } from '../../common/utils/coded-message.util';
import {
  CodedNotFoundException,
  CodedConflictException,
} from '../../common/utils/coded-exception.util';
import {
  CreateCountryDto,
  UpdateCountryDto,
  CreateStateDto,
  UpdateStateDto,
  CreateTownDto,
  UpdateTownDto,
  CreateVillageDto,
  UpdateVillageDto,
  CreateTalukDto,
  UpdateTalukDto,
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
    @InjectRepository(TalukEntity)
    private readonly talukRepo: Repository<TalukEntity>,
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
    if (!country) throw new CodedNotFoundException('GEOGRAPHY.COUNTRY_NOT_FOUND', `Country '${code}' not found.`, { code });
    return country;
  }

  async createCountry(dto: CreateCountryDto): Promise<CountryEntity> {
    const exists = await this.countryRepo.findOne({
      where: { code: dto.code.toUpperCase() },
    });
    if (exists)
      throw new CodedConflictException('GEOGRAPHY.COUNTRY_ALREADY_EXISTS', `Country '${dto.code}' already exists.`, { code: dto.code });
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

  /**
   * Two places with the same name under one parent ("Karnataka" and
   * "karnataka") split addresses and reports. Names are compared trimmed
   * and case-insensitively; `exceptId` skips the row being renamed.
   */
  private async assertUniqueName(
    repo: Repository<any>, parentKey: 'countryCode' | 'stateId' | 'townId' | 'talukId', parentValue: string,
    name: string | undefined, code: string, exceptId?: string,
  ) {
    const clean = name?.trim();
    if (!clean) return;
    const clash = await repo.findOne({
      where: {
        [parentKey]: parentValue,
        name: Raw((col) => `lower(btrim(${col})) = lower(:n)`, { n: clean }),
        ...(exceptId ? { id: Not(exceptId) } : {}),
      },
    });
    if (clash) throw new CodedConflictException(code, `'${clean}' already exists here.`, { name: clean });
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
    if (!state) throw new CodedNotFoundException('GEOGRAPHY.STATE_NOT_FOUND', `State '${id}' not found.`, { id });
    return state;
  }

  async createState(
    countryCode: string,
    dto: CreateStateDto,
  ): Promise<StateEntity> {
    await this.findCountry(countryCode);
    await this.assertUniqueName(this.stateRepo, 'countryCode', countryCode.toUpperCase(), dto.name, 'GEOGRAPHY.STATE_NAME_EXISTS');
    return this.stateRepo.save(
      this.stateRepo.create({ ...dto, name: dto.name?.trim(), countryCode: countryCode.toUpperCase() }),
    );
  }

  async updateState(id: string, dto: UpdateStateDto): Promise<StateEntity> {
    const state = await this.findState(id);
    await this.assertUniqueName(this.stateRepo, 'countryCode', state.countryCode, dto.name, 'GEOGRAPHY.STATE_NAME_EXISTS', id);
    Object.assign(state, dto, dto.name ? { name: dto.name.trim() } : {});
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
    if (!town) throw new CodedNotFoundException('GEOGRAPHY.TOWN_NOT_FOUND', `Town '${id}' not found.`, { id });
    return town;
  }

  async createTown(stateId: string, dto: CreateTownDto): Promise<TownEntity> {
    await this.findState(stateId);
    await this.assertUniqueName(this.townRepo, 'stateId', stateId, dto.name, 'GEOGRAPHY.TOWN_NAME_EXISTS');
    return this.townRepo.save(this.townRepo.create({ ...dto, name: dto.name?.trim(), stateId }));
  }

  async updateTown(id: string, dto: UpdateTownDto): Promise<TownEntity> {
    const town = await this.findTown(id);
    await this.assertUniqueName(this.townRepo, 'stateId', town.stateId, dto.name, 'GEOGRAPHY.TOWN_NAME_EXISTS', id);
    Object.assign(town, dto, dto.name ? { name: dto.name.trim() } : {});
    return this.townRepo.save(town);
  }

  // ─── TALUKS (between a district and its villages) ───────────────────────────

  async findTaluks(townId: string, activeOnly = false): Promise<TalukEntity[]> {
    await this.findTown(townId);
    return this.talukRepo.find({
      where: { townId, ...(activeOnly ? { isActive: true } : {}) },
      order: { name: 'ASC' },
      take: 1000,
    });
  }

  async findTaluk(id: string): Promise<TalukEntity> {
    const taluk = await this.talukRepo.findOne({ where: { id } });
    if (!taluk) throw new CodedNotFoundException('GEOGRAPHY.TALUK_NOT_FOUND', `Taluk '${id}' not found.`, { id });
    return taluk;
  }

  async createTaluk(townId: string, dto: CreateTalukDto): Promise<TalukEntity> {
    await this.findTown(townId);
    await this.assertUniqueName(this.talukRepo, 'townId', townId, dto.name, 'GEOGRAPHY.TALUK_NAME_EXISTS');
    return this.talukRepo.save(this.talukRepo.create({ ...dto, name: dto.name?.trim(), townId }));
  }

  async updateTaluk(id: string, dto: UpdateTalukDto): Promise<TalukEntity> {
    const taluk = await this.findTaluk(id);
    await this.assertUniqueName(this.talukRepo, 'townId', taluk.townId, dto.name, 'GEOGRAPHY.TALUK_NAME_EXISTS', id);
    Object.assign(taluk, dto, dto.name ? { name: dto.name.trim() } : {});
    return this.talukRepo.save(taluk);
  }

  /**
   * Records keep their place as a name (customers, branches and banks copy
   * the district into `city`, then taluk, village, state, country). Deleting
   * a place still written on any of them would leave addresses pointing at
   * nothing in the pick lists, so it is refused with who uses it.
   */
  private async assertPlaceUnused(column: 'country' | 'state' | 'city' | 'taluk' | 'village', names: string[], label: string) {
    const wanted = names.filter(Boolean).map((n) => n.trim().toLowerCase());
    if (!wanted.length) return;
    // Counted across every bank by a database function that returns
    // numbers only (this request's own view sees just one bank's rows).
    const [row] = await this.villageRepo.manager.query(
      `SELECT customers, branches, banks FROM place_in_use_counts($1, $2)`,
      [column, wanted],
    );
    const customers = Number(row?.customers ?? 0);
    const branches = Number(row?.branches ?? 0);
    const banks = Number(row?.banks ?? 0);
    if (customers + branches + banks > 0) {
      throw new CodedConflictException(
        'GEOGRAPHY.IN_USE',
        `Cannot delete '${label}': it is used by ${customers} customer(s), ${branches} branch(es) and ${banks} bank(s). Change their address first, or switch it off instead.`,
        { name: label, customers, branches, banks },
      );
    }
  }

  async removeTaluk(id: string) {
    const taluk = await this.findTaluk(id);
    const count = await this.villageRepo.count({ where: { talukId: taluk.id } });
    if (count > 0) {
      throw new CodedConflictException(
        'GEOGRAPHY.TALUK_HAS_VILLAGES',
        `Cannot delete this taluk — ${count} village(s) exist under it. Delete those first.`,
        { count },
      );
    }
    await this.assertPlaceUnused('taluk', [taluk.name], taluk.name);
    await this.talukRepo.remove(taluk);
    return codedMessage('GEOGRAPHY.TALUK_DELETED', `Taluk '${taluk.name}' deleted.`, { name: taluk.name });
  }

  async findVillagesInTaluk(talukId: string, activeOnly = false): Promise<VillageEntity[]> {
    await this.findTaluk(talukId);
    return this.villageRepo.find({
      where: { talukId, ...(activeOnly ? { isActive: true } : {}) },
      order: { name: 'ASC' },
      take: 1000,
    });
  }

  async createVillageInTaluk(talukId: string, dto: CreateVillageDto): Promise<VillageEntity> {
    const taluk = await this.findTaluk(talukId);
    await this.assertUniqueName(this.villageRepo, 'talukId', talukId, dto.name, 'GEOGRAPHY.VILLAGE_NAME_EXISTS');
    return this.villageRepo.save(this.villageRepo.create({ ...dto, name: dto.name?.trim(), townId: taluk.townId, talukId }));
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
    if (!village) throw new CodedNotFoundException('GEOGRAPHY.VILLAGE_NOT_FOUND', `Village '${id}' not found.`, { id });
    return village;
  }

  async createVillage(
    townId: string,
    dto: CreateVillageDto,
  ): Promise<VillageEntity> {
    await this.findTown(townId);
    await this.assertUniqueName(this.villageRepo, 'townId', townId, dto.name, 'GEOGRAPHY.VILLAGE_NAME_EXISTS');
    return this.villageRepo.save(this.villageRepo.create({ ...dto, name: dto.name?.trim(), townId }));
  }

  async updateVillage(
    id: string,
    dto: UpdateVillageDto,
  ): Promise<VillageEntity> {
    const village = await this.findVillage(id);
    await this.assertUniqueName(this.villageRepo, 'townId', village.townId, dto.name, 'GEOGRAPHY.VILLAGE_NAME_EXISTS', id);
    Object.assign(village, dto, dto.name ? { name: dto.name.trim() } : {});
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
      throw new CodedConflictException(
        'GEOGRAPHY.COUNTRY_HAS_STATES',
        `Cannot delete '${code}' — ${stateCount} state(s) exist under it. Delete those first.`,
        { code, count: stateCount },
      );
    }
    await this.assertPlaceUnused('country', [country.name, country.code], country.name);
    await this.countryRepo.remove(country);
    return codedMessage('GEOGRAPHY.COUNTRY_DELETED', `Country '${code}' deleted.`, { code });
  }

  async removeState(id: string) {
    const state = await this.findState(id);
    const townCount = await this.townRepo.count({
      where: { stateId: state.id },
    });
    if (townCount > 0) {
      throw new CodedConflictException(
        'GEOGRAPHY.STATE_HAS_TOWNS',
        `Cannot delete this state — ${townCount} town(s) exist under it. Delete those first.`,
        { count: townCount },
      );
    }
    await this.assertPlaceUnused('state', [state.name, (state as any).code], state.name);
    await this.stateRepo.remove(state);
    return codedMessage('GEOGRAPHY.STATE_DELETED', `State '${id}' deleted.`, { id });
  }

  async removeTown(id: string) {
    const town = await this.findTown(id);
    const talukCount = await this.talukRepo.count({ where: { townId: town.id } });
    if (talukCount > 0) {
      throw new CodedConflictException(
        'GEOGRAPHY.TOWN_HAS_TALUKS',
        `Cannot delete this district — ${talukCount} taluk(s) exist under it. Delete those first.`,
        { count: talukCount },
      );
    }
    const villageCount = await this.villageRepo.count({
      where: { townId: town.id },
    });
    if (villageCount > 0) {
      throw new CodedConflictException(
        'GEOGRAPHY.TOWN_HAS_VILLAGES',
        `Cannot delete this town — ${villageCount} village(s) exist under it. Delete those first.`,
        { count: villageCount },
      );
    }
    await this.assertPlaceUnused('city', [town.name], town.name);
    await this.townRepo.remove(town);
    return codedMessage('GEOGRAPHY.TOWN_DELETED', `Town '${id}' deleted.`, { id });
  }

  async removeVillage(id: string) {
    const village = await this.findVillage(id);
    await this.assertPlaceUnused('village', [village.name], village.name);
    await this.villageRepo.remove(village);
    return codedMessage('GEOGRAPHY.VILLAGE_DELETED', `Village '${id}' deleted.`, { id });
  }
}
