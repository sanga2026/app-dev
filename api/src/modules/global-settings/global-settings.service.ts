// src/modules/global-settings/global-settings.service.ts

import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { GlobalSettingEntity } from './entities/global-setting.entity';
import {
  CreateSettingDto,
  UpdateSettingDto,
  SettingType,
} from './dto/global-setting.dto';
import { getErrorMessage } from '../../common/utils/error-handler.util';
import {
  CodedConflictException,
  CodedNotFoundException,
  CodedBadRequestException,
} from '../../common/utils/coded-exception.util';

@Injectable()
export class GlobalSettingsService {
  private readonly logger = new Logger(GlobalSettingsService.name);
  private cache: Record<string, any> | null = null;

  constructor(
    @InjectRepository(GlobalSettingEntity)
    private readonly settingRepo: Repository<GlobalSettingEntity>,
  ) {}

  // 🚀 1. GET ALL (Highly performant via Cache)
  // This is the PUBLIC, unauthenticated app-initializer endpoint — every
  // user's app load depends on it. A single malformed row (e.g. a setting
  // whose `type` was switched to 'json' without its `value` ever being
  // re-validated against that new type — see updateSetting()'s own guard
  // against that now) must never be able to throw here and take the whole
  // endpoint down for everyone; skip and log that one row instead.
  async getAllSettings(): Promise<Record<string, any>> {
    if (this.cache) return this.cache;

    const settings = await this.settingRepo.find();

    this.cache = settings.reduce(
      (acc, item) => {
        try {
          let val: any = item.value;
          if (item.type === 'json') val = JSON.parse(item.value);
          if (item.type === 'number') val = Number(item.value);
          if (item.type === 'boolean') val = item.value === 'true';
          acc[item.key] = val;
        } catch {
          this.logger.error(
            `[GLOBAL_SETTING_CORRUPT]: '${item.key}' has a value that doesn't match its declared type '${item.type}' — omitted from the response.`,
          );
        }
        return acc;
      },
      {} as Record<string, any>,
    );

    return this.cache;
  }

  // 🛡️ 2. CREATE (Hacker-Free Validation)
  async createSetting(
    dto: CreateSettingDto,
    adminId: string | null,
  ): Promise<GlobalSettingEntity> {
    // Check if key already exists
    const existing = await this.settingRepo.findOne({
      where: { key: dto.key },
    });
    if (existing) {
      throw new CodedConflictException(
        'GLOBAL_SETTINGS.KEY_ALREADY_EXISTS',
        `Setting with key '${dto.key}' already exists.`,
        { key: dto.key },
      );
    }

    this.validateValueFormat(dto.value, dto.type);

    // 🚀 Explicit Mapping: Fixes the TS Array error AND prevents prototype pollution
    const newSetting = this.settingRepo.create({
      key: dto.key,
      value: dto.value,
      type: dto.type,
      description: dto.description,
      createdBy: adminId,
    });

    // Explicitly tell TypeORM to save a single entity
    const saved = await this.settingRepo.save<GlobalSettingEntity>(newSetting);

    this.cache = null; // 🧨 Invalidate cache
    this.logger.log(
      `[GLOBAL_SETTING_CREATED]: '${dto.key}' created by Admin ${adminId}`,
    );

    return saved;
  }

  // 🛡️ 3. UPDATE
  async updateSetting(
    key: string,
    dto: UpdateSettingDto,
    adminId: string | null,
  ): Promise<GlobalSettingEntity> {
    const setting = await this.settingRepo.findOne({ where: { key } });
    if (!setting) {
      throw new CodedNotFoundException('GLOBAL_SETTINGS.KEY_NOT_FOUND', `Setting with key '${key}' not found.`, { key });
    }

    // Whichever of type/value actually changes, re-validate the EFFECTIVE
    // pair before saving — changing only `type` (e.g. 'string' -> 'json')
    // left the old, now-mismatched value in place unchecked, and the next
    // getAllSettings() cache rebuild would throw trying to JSON.parse a
    // plain string. A type-only change must be held to the same format
    // check a value-only change already gets.
    if (dto.type || dto.value) {
      const effectiveType = dto.type ?? (setting.type as SettingType);
      const effectiveValue = dto.value ?? setting.value;
      this.validateValueFormat(effectiveValue, effectiveType);
      if (dto.type) setting.type = dto.type;
      if (dto.value) setting.value = dto.value;
    }

    if (dto.description) setting.description = dto.description;
    setting.updatedBy = adminId;

    const updated = await this.settingRepo.save(setting);
    this.cache = null; // 🧨 Invalidate cache
    this.logger.log(
      `[GLOBAL_SETTING_UPDATED]: '${key}' updated by Admin ${adminId}`,
    );

    return updated;
  }

  // 🗑️ 4. DELETE — removes a setting entirely (distinct from setting it to a
  // falsy/empty value) so a caller can tell "genuinely never configured"
  // apart from "configured to nothing." No-op (not an error) if the key
  // was never set, matching the idempotent DELETE convention used elsewhere
  // in this API.
  async deleteSetting(key: string): Promise<void> {
    await this.settingRepo.delete({ key });
    this.cache = null; // 🧨 Invalidate cache
    this.logger.log(`[GLOBAL_SETTING_DELETED]: '${key}'`);
  }

  // 🔍 SECURITY GUARD: Prevents corrupting the frontend by saving bad JSON or booleans
  private validateValueFormat(value: string, type: SettingType) {
    if (type === SettingType.BOOLEAN && value !== 'true' && value !== 'false') {
      throw new CodedBadRequestException(
        'GLOBAL_SETTINGS.BOOLEAN_VALUE_INVALID',
        'Boolean type values must be exactly "true" or "false".',
      );
    }
    if (type === SettingType.NUMBER && isNaN(Number(value))) {
      throw new CodedBadRequestException('GLOBAL_SETTINGS.NUMBER_VALUE_INVALID', 'Number type values must be numeric.');
    }
    if (type === SettingType.JSON) {
      try {
        JSON.parse(value);
      } catch (e) {
        throw new CodedBadRequestException(
          'GLOBAL_SETTINGS.JSON_VALUE_INVALID',
          `Invalid JSON format provided: ${getErrorMessage(e)}`,
          { error: getErrorMessage(e) },
        );
      }
    }
  }
}
