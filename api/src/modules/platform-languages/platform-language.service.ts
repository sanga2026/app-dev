import {
  Injectable,
  NotFoundException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PlatformLanguageEntity } from './entities/platform-language.entity';
import { UserEntity } from '../users/entities/user.entity';
import {
  CreatePlatformLanguageDto,
  UpdatePlatformLanguageDto,
} from './dto/platform-language.dto';

@Injectable()
export class PlatformLanguageService {
  constructor(
    @InjectRepository(PlatformLanguageEntity)
    private readonly repo: Repository<PlatformLanguageEntity>,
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
    if (!def) throw new NotFoundException('No default platform language configured.');
    return def;
  }

  async create(
    dto: CreatePlatformLanguageDto,
    user: UserEntity,
  ): Promise<PlatformLanguageEntity> {
    const existing = await this.repo.findOne({ where: { code: dto.code } });
    if (existing) {
      throw new ConflictException(`Language code '${dto.code}' already exists.`);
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
    if (!entry) throw new NotFoundException('Language not found.');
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
    if (!entry) throw new NotFoundException('Language not found.');
    if (entry.isDefault && !isActive) {
      throw new ForbiddenException(
        `'${entry.name}' is the platform's default language and cannot be deactivated. Set a different default first.`,
      );
    }
    if (!isActive) {
      const activeCount = await this.repo.count({ where: { isActive: true } });
      if (activeCount <= 1) {
        throw new ConflictException(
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
    if (!entry) throw new NotFoundException('Language not found.');
    if (!entry.isActive) {
      throw new ConflictException('Cannot make an inactive language the default. Activate it first.');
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
    if (!entry) throw new NotFoundException('Language not found.');
    if (entry.isDefault) {
      throw new ForbiddenException(
        `'${entry.name}' is the platform's default language and cannot be deleted. Set a different default first.`,
      );
    }
    await this.repo.remove(entry);
    return { success: true, message: `'${entry.name}' removed.` };
  }
}
