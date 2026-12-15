import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, Not, IsNull } from 'typeorm';
import {
  CodedNotFoundException,
  CodedConflictException,
  CodedBadRequestException,
} from '../../common/utils/coded-exception.util';
import { UserEntity } from '../users/entities/user.entity';
import { GlCatalogueGroupEntity } from './entities/gl-catalogue-group.entity';
import { GlCatalogueHeadEntity } from './entities/gl-catalogue-head.entity';
import { GlCatalogueAdoptionEntity } from './entities/gl-catalogue-adoption.entity';
import { GlGroupEntity, GlGroupType } from './entities/gl-group.entity';
import { GlAccountEntity, GlAccountKind } from './entities/gl-account.entity';
import { GlobalSettingEntity } from '../global-settings/entities/global-setting.entity';
import { PlatformLanguageService } from '../platform-languages/platform-language.service';
import {
  GL_RESERVED_CODE_MAX_KEY,
  GL_RESERVED_CODE_MAX_DEFAULT,
} from './chart-of-accounts.const';
import {
  CreateGlCatalogueGroupDto, UpdateGlCatalogueGroupDto,
  CreateGlCatalogueHeadDto, UpdateGlCatalogueHeadDto,
} from './dto/gl-catalogue.dto';

/**
 * The platform's own chart of accounts, which every bank inherits.
 *
 * The problem this solves is that a chart of accounts is about 80% identical
 * across cooperative credit societies and 20% genuinely theirs. Every society
 * has Cash in Hand, Savings Bank A/c and Statutory Reserve Fund because the
 * law and the product set leave no choice; only "Shri Mahalaxmi Deposit" is
 * theirs. Before this, all 100% of it was retyped per bank, which meant the
 * common 80% drifted -- the same heading spelled differently at two
 * societies, and no way to say anything true across them.
 *
 * So: the platform curates the common part once, in every language; a bank
 * adopts it; a bank invents the rest above the reserved code band. Nothing is
 * pushed onto a bank that has renamed it -- a society that calls head 16
 * something else keeps its own wording forever.
 */
@Injectable()
export class GlCatalogueService {
  private readonly logger = new Logger(GlCatalogueService.name);

  constructor(
    @InjectRepository(GlCatalogueGroupEntity)
    private readonly groupRepo: Repository<GlCatalogueGroupEntity>,
    @InjectRepository(GlCatalogueHeadEntity)
    private readonly headRepo: Repository<GlCatalogueHeadEntity>,
    @InjectRepository(GlGroupEntity)
    private readonly bankGroupRepo: Repository<GlGroupEntity>,
    @InjectRepository(GlAccountEntity)
    private readonly bankHeadRepo: Repository<GlAccountEntity>,
    @InjectRepository(GlCatalogueAdoptionEntity)
    private readonly adoptionRepo: Repository<GlCatalogueAdoptionEntity>,
    @InjectRepository(GlobalSettingEntity)
    private readonly settingRepo: Repository<GlobalSettingEntity>,
    private readonly platformLanguages: PlatformLanguageService,
  ) {}

  // ── Language ──────────────────────────────────────────────────────────

  /**
   * The name to show a viewer, in the language they are actually reading in.
   *
   * Falls back the same way reference data does and for the same reason: a
   * head must always render as SOMETHING. A society that has not translated
   * its chart into Hindi yet should show a Hindi-speaking teller the English
   * name, not an empty cell that looks like a broken screen.
   */
  static resolveName(
    names: Record<string, string> | null | undefined,
    lang: string,
    defaultLang = 'en',
    fallback = '',
  ): string {
    const m = names ?? {};
    return m[lang] || m[defaultLang] || Object.values(m)[0] || fallback;
  }

  private async assertDefaultLanguageName(names: Record<string, string>) {
    const def = await this.platformLanguages.getDefault();
    if (!names?.[def.code]?.trim()) {
      throw new CodedBadRequestException(
        'GL_CATALOGUE.DEFAULT_LANGUAGE_NAME_REQUIRED',
        `A name in the platform's default language (${def.name}) is required.`,
        { name: def.name },
      );
    }
  }

  /** Trims, and drops empty slots so an untranslated language is absent
   *  rather than present-and-blank -- resolveName treats those differently. */
  private clean(names: Record<string, string>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(names ?? {})) {
      const t = (v ?? '').trim();
      if (t) out[k] = t;
    }
    return out;
  }

  // ── The reserved band ─────────────────────────────────────────────────

  async reservedMax(): Promise<number> {
    const row = await this.settingRepo.findOne({ where: { key: GL_RESERVED_CODE_MAX_KEY } });
    const n = Number(row?.value);
    return Number.isFinite(n) && n > 0 ? n : GL_RESERVED_CODE_MAX_DEFAULT;
  }

  /**
   * Moving the boundary is safe outward and dangerous inward, so inward is
   * refused: lowering it below a code the catalogue already uses would strand
   * that head in the banks' own numbering space, where a bank could later
   * collide with it. The check is against the catalogue rather than against
   * the banks because the catalogue is the thing we promise is identical
   * everywhere.
   */
  async setReservedMax(value: number, user: UserEntity): Promise<number> {
    const highest = await this.headRepo
      .createQueryBuilder('h')
      .select('COALESCE(MAX(h.code), 0)', 'max')
      .getRawOne<{ max: string }>();
    const highestCode = Number(highest?.max ?? 0);
    if (value < highestCode) {
      throw new CodedBadRequestException(
        'GL_CATALOGUE.RESERVED_MAX_TOO_LOW',
        `The catalogue already ships head ${highestCode}, so the reserved band cannot stop at ${value}. Retire that head first, or set the boundary to ${highestCode} or above.`,
        { highestCode, value },
      );
    }
    const existing = await this.settingRepo.findOne({ where: { key: GL_RESERVED_CODE_MAX_KEY } });
    if (existing) {
      existing.value = String(value);
      existing.updatedBy = user.id;
      await this.settingRepo.save(existing);
    } else {
      await this.settingRepo.save(this.settingRepo.create({
        key: GL_RESERVED_CODE_MAX_KEY,
        value: String(value),
        type: 'number',
        description:
          'Highest ledger head number reserved for the platform catalogue. A bank numbers its own heads above this.',
        createdBy: user.id,
        updatedBy: user.id,
      }));
    }
    return value;
  }

  // ── Reading ───────────────────────────────────────────────────────────

  async listGroups(includeInactive = false) {
    return this.groupRepo.find({
      where: includeInactive ? {} : { isActive: true },
      order: { type: 'ASC', displayOrder: 'ASC', code: 'ASC' },
    });
  }

  /**
   * Heads, each carrying how many banks have taken it. The count is what
   * makes the screen answerable rather than decorative: it is the difference
   * between "rename this freely" and "this is live in 40 societies".
   */
  async listHeads(includeInactive = false) {
    const heads = await this.headRepo.find({
      where: includeInactive ? {} : { isActive: true },
      order: { groupType: 'ASC', code: 'ASC' },
    });
    if (!heads.length) return [];

    // From the adoption table, NOT from gl_accounts. That table is Tier A
    // and scoped to one bank; the only person who opens this screen is a
    // Platform Owner with no bank, so counting there returned 0 for every
    // head while 126 were in fact adopted.
    const rows = await this.adoptionRepo
      .createQueryBuilder('x')
      .select('x.catalogue_code', 'code')
      .addSelect('COUNT(DISTINCT x.bank_id)', 'banks')
      .groupBy('x.catalogue_code')
      .getRawMany<{ code: number; banks: string }>();
    const adopted = new Map(rows.map((r) => [Number(r.code), Number(r.banks)]));

    return heads.map((h) => ({ ...h, adoptedByBanks: adopted.get(h.code) ?? 0 }));
  }

  // ── Groups ────────────────────────────────────────────────────────────

  async createGroup(dto: CreateGlCatalogueGroupDto, user: UserEntity) {
    const names = this.clean(dto.names);
    await this.assertDefaultLanguageName(names);
    await this.assertGroupCodeFree(dto.type, dto.code);
    return this.groupRepo.save(
      this.groupRepo.create({
        type: dto.type,
        code: dto.code,
        names,
        displayOrder: dto.displayOrder ?? dto.code * 10,
        isProtected: dto.isProtected ?? false,
        isActive: true,
        createdBy: user.id,
        updatedBy: user.id,
      }),
    );
  }

  private async assertGroupCodeFree(type: GlGroupType, code: number, exceptId?: string) {
    const clash = await this.groupRepo.findOne({
      where: exceptId ? { type, code, id: Not(exceptId) } : { type, code },
    });
    if (clash) {
      throw new CodedConflictException(
        'GL_CATALOGUE.GROUP_CODE_TAKEN',
        `${type} group ${code} is already "${GlCatalogueService.resolveName(clash.names, 'en')}".`,
        { code },
      );
    }
  }

  async updateGroup(id: string, dto: UpdateGlCatalogueGroupDto, user: UserEntity) {
    const group = await this.groupRepo.findOne({ where: { id } });
    if (!group) {
      throw new CodedNotFoundException('GL_CATALOGUE.GROUP_NOT_FOUND', 'That catalogue group no longer exists.');
    }

    if (dto.code != null && dto.code !== group.code) {
      // A group number that banks are already carrying is not renumberable:
      // their heads point at it and their statements print it.
      const carried = await this.bankGroupRepo.count({
        where: { catalogueCode: group.code, type: group.type },
      });
      if (carried > 0) {
        throw new CodedBadRequestException(
          'GL_CATALOGUE.GROUP_CODE_IN_USE',
          `${carried} bank(s) already carry this heading as ${group.type} group ${group.code}, so its number is fixed. Its name can still be changed in any language.`,
          { carried, code: group.code },
        );
      }
      await this.assertGroupCodeFree(group.type, dto.code, id);
      group.code = dto.code;
    }
    if (dto.names) {
      const names = this.clean(dto.names);
      await this.assertDefaultLanguageName(names);
      group.names = names;
    }
    if (dto.displayOrder != null) group.displayOrder = dto.displayOrder;
    group.updatedBy = user.id;
    return this.groupRepo.save(group);
  }

  async toggleGroup(id: string, isActive: boolean, user: UserEntity) {
    const group = await this.groupRepo.findOne({ where: { id } });
    if (!group) {
      throw new CodedNotFoundException('GL_CATALOGUE.GROUP_NOT_FOUND', 'That catalogue group no longer exists.');
    }
    if (!isActive && group.isProtected) {
      throw new CodedBadRequestException(
        'GL_CATALOGUE.GROUP_PROTECTED',
        'Automatic posting resolves to this heading, so it cannot be retired.',
      );
    }
    if (!isActive) {
      const heads = await this.headRepo.count({
        where: { groupType: group.type, groupCode: group.code, isActive: true },
      });
      if (heads > 0) {
        throw new CodedBadRequestException(
          'GL_CATALOGUE.GROUP_HAS_HEADS',
          `${heads} catalogue head(s) still sit under this heading. Retire or move them first.`,
          { heads },
        );
      }
    }
    group.isActive = isActive;
    group.updatedBy = user.id;
    return this.groupRepo.save(group);
  }

  async removeGroup(id: string) {
    const group = await this.groupRepo.findOne({ where: { id } });
    if (!group) {
      throw new CodedNotFoundException('GL_CATALOGUE.GROUP_NOT_FOUND', 'That catalogue group no longer exists.');
    }
    const heads = await this.headRepo.count({
      where: { groupType: group.type, groupCode: group.code },
    });
    if (heads > 0) {
      throw new CodedBadRequestException(
        'GL_CATALOGUE.GROUP_HAS_HEADS',
        `${heads} catalogue head(s) sit under this heading.`,
        { heads },
      );
    }
    const carried = await this.bankGroupRepo.count({
      where: { catalogueCode: group.code, type: group.type },
    });
    if (carried > 0) {
      throw new CodedBadRequestException(
        'GL_CATALOGUE.GROUP_ADOPTED',
        `${carried} bank(s) already carry this heading. Retire it instead.`,
        { carried },
      );
    }
    await this.groupRepo.remove(group);
    return { success: true as const, message: 'Catalogue group removed.' };
  }

  // ── Heads ─────────────────────────────────────────────────────────────

  /**
   * A new catalogue head must sit inside the reserved band, because the whole
   * promise of the band is that a bank may number freely above it. Shipping a
   * head above the boundary would land it in numbering a bank already
   * considers its own.
   */
  async createHead(dto: CreateGlCatalogueHeadDto, user: UserEntity) {
    const names = this.clean(dto.names);
    await this.assertDefaultLanguageName(names);

    const reserved = await this.reservedMax();
    if (dto.code > reserved) {
      throw new CodedBadRequestException(
        'GL_CATALOGUE.CODE_ABOVE_RESERVED',
        `Head ${dto.code} is above the reserved band (1-${reserved}), which belongs to the banks. Use a number inside the band, or raise the boundary first.`,
        { code: dto.code, reserved },
      );
    }
    const clash = await this.headRepo.findOne({ where: { code: dto.code } });
    if (clash) {
      throw new CodedConflictException(
        'GL_CATALOGUE.HEAD_CODE_TAKEN',
        `Head ${dto.code} is already "${GlCatalogueService.resolveName(clash.names, 'en')}".`,
        { code: dto.code },
      );
    }
    await this.assertGroupExists(dto.groupType, dto.groupCode);
    this.assertControlWired(dto.kind, dto.controlAccountType);

    if (dto.systemKey) {
      const keyClash = await this.headRepo.findOne({ where: { systemKey: dto.systemKey } });
      if (keyClash) {
        throw new CodedConflictException(
          'GL_CATALOGUE.SYSTEM_KEY_TAKEN',
          `Another catalogue head already answers to "${dto.systemKey}". Automatic posting resolves by that key, so it has to be unique.`,
          { systemKey: dto.systemKey },
        );
      }
    }

    return this.headRepo.save(
      this.headRepo.create({
        groupType: dto.groupType,
        groupCode: dto.groupCode,
        code: dto.code,
        names,
        kind: dto.kind ?? GlAccountKind.STANDARD,
        controlAccountType: dto.controlAccountType ?? null,
        systemKey: dto.systemKey ?? null,
        displayOrder: dto.displayOrder ?? dto.code,
        isProtected: dto.isProtected ?? false,
        isActive: true,
        createdBy: user.id,
        updatedBy: user.id,
      }),
    );
  }

  private async assertGroupExists(type: GlGroupType, code: number) {
    const group = await this.groupRepo.findOne({ where: { type, code, isActive: true } });
    if (!group) {
      throw new CodedBadRequestException(
        'GL_CATALOGUE.GROUP_NOT_FOUND',
        `There is no active ${type} group numbered ${code} to put this head under.`,
        { type, code },
      );
    }
  }

  /** A CONTROL head whose account type is missing would silently never
   *  reconcile -- the one failure a control head exists to prevent. */
  private assertControlWired(
    kind: GlAccountKind | undefined,
    controlAccountType: string | null | undefined,
  ) {
    if (kind === GlAccountKind.CONTROL && !controlAccountType) {
      throw new CodedBadRequestException(
        'GL_CATALOGUE.CONTROL_NEEDS_TYPE',
        'A control head has to say which customer account type rolls up into it, otherwise it can never be reconciled.',
      );
    }
  }

  async updateHead(id: string, dto: UpdateGlCatalogueHeadDto, user: UserEntity) {
    const head = await this.headRepo.findOne({ where: { id } });
    if (!head) {
      throw new CodedNotFoundException('GL_CATALOGUE.HEAD_NOT_FOUND', 'That catalogue head no longer exists.');
    }

    const adopted = await this.adoptionRepo.count({ where: { catalogueCode: head.code } });

    if (dto.code != null && dto.code !== head.code) {
      if (adopted > 0) {
        throw new CodedBadRequestException(
          'GL_CATALOGUE.HEAD_CODE_IN_USE',
          `${adopted} bank(s) already carry head ${head.code} and print that number on their day book, so it is fixed. Its name can still be changed in any language.`,
          { adopted, code: head.code },
        );
      }
      const reserved = await this.reservedMax();
      if (dto.code > reserved) {
        throw new CodedBadRequestException(
          'GL_CATALOGUE.CODE_ABOVE_RESERVED',
          `Head ${dto.code} is above the reserved band (1-${reserved}), which belongs to the banks.`,
          { code: dto.code, reserved },
        );
      }
      const clash = await this.headRepo.findOne({ where: { code: dto.code } });
      if (clash) {
        throw new CodedConflictException(
          'GL_CATALOGUE.HEAD_CODE_TAKEN',
          `Head ${dto.code} is already taken.`,
          { code: dto.code },
        );
      }
      head.code = dto.code;
    }

    if (dto.groupType || dto.groupCode != null) {
      const type = dto.groupType ?? head.groupType;
      const code = dto.groupCode ?? head.groupCode;
      await this.assertGroupExists(type, code);
      head.groupType = type;
      head.groupCode = code;
    }
    if (dto.kind) head.kind = dto.kind;
    if (dto.controlAccountType !== undefined) head.controlAccountType = dto.controlAccountType;
    this.assertControlWired(head.kind, head.controlAccountType);
    if (dto.displayOrder != null) head.displayOrder = dto.displayOrder;

    if (dto.names) {
      const names = this.clean(dto.names);
      await this.assertDefaultLanguageName(names);
      head.names = names;
    }
    head.updatedBy = user.id;
    return this.headRepo.save(head);
  }

  async toggleHead(id: string, isActive: boolean, user: UserEntity) {
    const head = await this.headRepo.findOne({ where: { id } });
    if (!head) {
      throw new CodedNotFoundException('GL_CATALOGUE.HEAD_NOT_FOUND', 'That catalogue head no longer exists.');
    }
    if (!isActive && head.isProtected) {
      throw new CodedBadRequestException(
        'GL_CATALOGUE.HEAD_PROTECTED',
        'The books cannot work without this head, so it cannot be retired.',
      );
    }
    head.isActive = isActive;
    head.updatedBy = user.id;
    return this.headRepo.save(head);
  }

  /**
   * Deleting is allowed only while nothing has taken it -- after that,
   * retiring is the honest operation, because the banks carrying it keep it
   * either way and a delete would only lose the record of where it came from.
   */
  async removeHead(id: string) {
    const head = await this.headRepo.findOne({ where: { id } });
    if (!head) {
      throw new CodedNotFoundException('GL_CATALOGUE.HEAD_NOT_FOUND', 'That catalogue head no longer exists.');
    }
    const adopted = await this.adoptionRepo.count({ where: { catalogueCode: head.code } });
    if (adopted > 0) {
      throw new CodedBadRequestException(
        'GL_CATALOGUE.HEAD_ADOPTED',
        `${adopted} bank(s) already carry this head. Retire it instead — that stops it being offered to new banks without disturbing the books that already use it.`,
        { adopted },
      );
    }
    await this.headRepo.remove(head);
    return { success: true as const, message: 'Catalogue head removed.' };
  }

}
