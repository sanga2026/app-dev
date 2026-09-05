import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Raw } from 'typeorm';
import { PlatformLanguageEntity } from './entities/platform-language.entity';
import { UserEntity } from '../users/entities/user.entity';
import {
  CreatePlatformLanguageDto,
  UpdatePlatformLanguageDto,
} from './dto/platform-language.dto';
import { codedMessage } from '../../common/utils/coded-message.util';
import {
  CodedNotFoundException,
  CodedConflictException,
  CodedForbiddenException,
} from '../../common/utils/coded-exception.util';

@Injectable()
export class PlatformLanguageService {
  constructor(
    @InjectRepository(PlatformLanguageEntity)
    private readonly repo: Repository<PlatformLanguageEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
  ) {}

  /** Public (no auth) — needed before login, at app bootstrap, to register
   * ngx-translate's available languages. Never leaks anything sensitive. */
  async findAll(includeInactive = false): Promise<PlatformLanguageEntity[]> {
    return this.repo.find({
      where: includeInactive ? {} : { isActive: true },
      order: { displayOrder: 'ASC', name: 'ASC' },
    });
  }

  async getDefault(): Promise<PlatformLanguageEntity> {
    const def = await this.repo.findOne({ where: { isDefault: true } });
    if (!def) throw new CodedNotFoundException('SYSTEM.NO_DEFAULT_LANGUAGE', 'No default platform language configured.');
    return def;
  }

  async create(
    dto: CreatePlatformLanguageDto,
    user: UserEntity,
  ): Promise<PlatformLanguageEntity> {
    const existing = await this.repo.findOne({ where: { code: dto.code } });
    if (existing) {
      throw new CodedConflictException('SYSTEM.LANGUAGE_CODE_EXISTS', `Language code '${dto.code}' already exists.`, { code: dto.code });
    }
    const entry = this.repo.create({
      ...dto,
      createdBy: user.id,
      updatedBy: user.id,
    });
    return this.repo.save(entry);
  }

  async update(
    code: string,
    dto: UpdatePlatformLanguageDto,
    user: UserEntity,
  ): Promise<PlatformLanguageEntity> {
    const entry = await this.repo.findOne({ where: { code } });
    if (!entry) throw new CodedNotFoundException('SYSTEM.LANGUAGE_NOT_FOUND', 'Language not found.');
    Object.assign(entry, dto);
    entry.updatedBy = user.id;
    return this.repo.save(entry);
  }

  async toggleStatus(
    code: string,
    isActive: boolean,
    user: UserEntity,
  ): Promise<PlatformLanguageEntity> {
    const entry = await this.repo.findOne({ where: { code } });
    if (!entry) throw new CodedNotFoundException('SYSTEM.LANGUAGE_NOT_FOUND', 'Language not found.');
    if (entry.isDefault && !isActive) {
      throw new CodedForbiddenException(
        'SYSTEM.LANGUAGE_DEFAULT_CANNOT_DEACTIVATE',
        `'${entry.name}' is the platform's default language and cannot be deactivated. Set a different default first.`,
        { name: entry.name },
      );
    }
    if (!isActive) {
      const activeCount = await this.repo.count({ where: { isActive: true } });
      if (activeCount <= 1) {
        throw new CodedConflictException(
          'SYSTEM.LANGUAGE_CANNOT_DEACTIVATE_LAST',
          'Cannot deactivate the last active language — the platform needs at least one.',
        );
      }
    }
    entry.isActive = isActive;
    entry.updatedBy = user.id;
    return this.repo.save(entry);
  }

  async setDefault(code: string, user: UserEntity): Promise<PlatformLanguageEntity> {
    const entry = await this.repo.findOne({ where: { code } });
    if (!entry) throw new CodedNotFoundException('SYSTEM.LANGUAGE_NOT_FOUND', 'Language not found.');
    if (!entry.isActive) {
      throw new CodedConflictException('SYSTEM.LANGUAGE_INACTIVE_CANNOT_BE_DEFAULT', 'Cannot make an inactive language the default. Activate it first.');
    }
    const current = await this.repo.findOne({ where: { isDefault: true } });
    if (current && current.code !== code) {
      current.isDefault = false;
      current.updatedBy = user.id;
      await this.repo.save(current);
    }
    entry.isDefault = true;
    entry.updatedBy = user.id;
    return this.repo.save(entry);
  }

  async remove(code: string): Promise<{ success: true; message: string }> {
    const entry = await this.repo.findOne({ where: { code } });
    if (!entry) throw new CodedNotFoundException('SYSTEM.LANGUAGE_NOT_FOUND', 'Language not found.');
    if (entry.isDefault) {
      throw new CodedForbiddenException(
        'SYSTEM.LANGUAGE_DEFAULT_UNDELETABLE',
        `'${entry.name}' is the platform's default language and cannot be deleted. Set a different default first.`,
        { name: entry.name },
      );
    }
    // No real DB FK — a user's chosen language is just a string in their
    // `preferences` JSONB bag, set via AuthService.setLanguageState()-driven
    // profile updates. Without this check, deleting a language a real user
    // has selected silently leaves them on a code ngx-translate can no
    // longer resolve (falls back to raw key strings everywhere) with zero
    // warning — same referential-integrity-guard pattern as every other
    // parent-delete in the app.
    const inUse = await this.userRepo.count({
      where: { preferences: Raw((alias) => `${alias}->>'language' = :code`, { code: entry.code }) },
    });
    if (inUse > 0) {
      throw new CodedConflictException(
        'SYSTEM.LANGUAGE_IN_USE',
        `Cannot delete '${entry.name}' — ${inUse} user(s) still have it selected as their language. Deactivate it instead if it shouldn't be offered anymore.`,
        { name: entry.name, count: inUse },
      );
    }
    await this.repo.remove(entry);
    return { success: true, ...codedMessage('SYSTEM.LANGUAGE_REMOVED', `'${entry.name}' removed.`, { name: entry.name }) };
  }
}
