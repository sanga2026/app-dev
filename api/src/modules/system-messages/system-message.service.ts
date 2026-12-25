import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import {
  CodedNotFoundException,
  CodedConflictException,
  CodedForbiddenException,
  CodedBadRequestException,
} from '../../common/utils/coded-exception.util';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SystemMessageEntity } from './entities/system-message.entity';
import { UserEntity } from '../users/entities/user.entity';
import { PlatformLanguageService } from '../platform-languages/platform-language.service';
import {
  CreateSystemMessageDto,
  UpdateSystemMessageDto,
} from './dto/system-message.dto';
import { codedMessage } from '../../common/utils/coded-message.util';

/**
 * Platform-managed, multi-language message catalog — see SystemMessageEntity's
 * doc comment for the architecture. Loaded once into RAM at boot (same
 * "GLOBAL_REGISTRY" pattern DocumentTypeService uses for KYC document rules)
 * and refreshed after every write, so every translate() call on the request
 * hot path is an O(1) in-memory Map lookup, never a query.
 */
@Injectable()
export class SystemMessageService implements OnModuleInit {
  private readonly logger = new Logger(SystemMessageService.name);
  private cache = new Map<string, SystemMessageEntity>();

  constructor(
    @InjectRepository(SystemMessageEntity)
    private readonly repo: Repository<SystemMessageEntity>,
    private readonly platformLanguageService: PlatformLanguageService,
  ) {}

  async onModuleInit() {
    await this.refreshCache();
  }

  async refreshCache(): Promise<void> {
    const all = await this.repo.find({ where: { isActive: true } });
    this.cache.clear();
    for (const m of all) this.cache.set(m.code, m);
    try {
      this.defaultLangCode = (await this.platformLanguageService.getDefault()).code;
    } catch {
      // Platform languages table not seeded yet (fresh install) — 'en'
      // stays a reasonable default until it is.
    }
    this.logger.log(`[CACHE_SYNC] Message registry refreshed. ${this.cache.size} active message(s) loaded.`);
  }

  /**
   * Resolves `code` to text in `lang`, falling back to the platform's
   * default language, then to any text the message has, then to `fallback`
   * (the caller's own hardcoded English string, if it passed one) and
   * finally to the bare code — so a lookup miss (a code an admin hasn't
   * added yet, a typo, a not-yet-migrated call site's fallback-only usage)
   * degrades gracefully instead of ever throwing or returning empty.
   * `{token}` markers in the resolved text are replaced from `params` —
   * plain string substitution, not a templating engine (every param this
   * app interpolates here is already-safe display text).
   */
  translate(
    code: string,
    lang: string,
    params?: Record<string, string | number>,
    fallback?: string,
  ): string {
    const msg = this.cache.get(code);
    const defaultLang = this.defaultLangCode;
    const text =
      msg?.texts?.[lang] ??
      msg?.texts?.[defaultLang] ??
      (msg ? Object.values(msg.texts)[0] : undefined) ??
      fallback ??
      code;
    if (!params) return text;
    return Object.entries(params).reduce(
      (acc, [key, value]) => acc.replaceAll(`{${key}}`, String(value)),
      text,
    );
  }

  /**
   * Resolves whichever of the two coded shapes a response body carries into
   * plain translated text — shared by the language-aware exception filter
   * (error responses) and MessageTranslationInterceptor (success responses),
   * so the two never drift into recognizing the shapes differently:
   *  1. `{ messageCode, messageParams, message: fallback, ...rest }` — a
   *     single coded message (see coded-exception.util.ts / codedMessage()
   *     in coded-message.util.ts). `message` is replaced in place, `rest` is
   *     preserved untouched (e.g. `remainingAttempts` on a login failure).
   *  2. `{ message: [{ code, fallback, params }, ...], ...rest }` — the
   *     ValidationPipe exceptionFactory's flattened per-field errors.
   * Anything that matches NEITHER shape (the vast majority of not-yet-
   * migrated hardcoded strings) passes through completely unchanged — this
   * is purely additive, never a behavior change for an untouched call site.
   */
  translateResponseBody(body: any, lang: string): any {
    if (!body || typeof body !== 'object') return body;
    if (typeof body.messageCode === 'string') {
      const { messageCode, messageParams, ...rest } = body;
      // A refusal about one form field keeps its name, so the screen can mark that field.
      const field = typeof messageParams?.field === 'string' ? { field: messageParams.field } : {};
      return { ...rest, ...field, message: this.translate(messageCode, lang, messageParams, body.message) };
    }
    if (Array.isArray(body.message) && body.message.length > 0 && body.message[0]?.code) {
      return {
        ...body,
        message: body.message.map((entry: any) =>
          this.translate(entry.code, lang, entry.params, entry.fallback),
        ),
      };
    }
    return body;
  }

  // Cached alongside the message registry itself so translate() (called on
  // the request hot path, including inside the global exception filter)
  // never awaits a DB round trip — refreshed whenever a platform language's
  // default flag could plausibly have changed, which in practice is never
  // during steady-state operation, so a slightly-stale value here (at most
  // until the next message write triggers refreshCache()) is an acceptable
  // trade for keeping translate() synchronous.
  private defaultLangCode = 'en';

  /** The caller's language for this request — the `X-Language` header the
   * frontend sends on every request (see api.interceptor.ts) wins;
   * otherwise the authenticated user's own saved preference; finally the
   * platform default. Header first, not the DB preference, deliberately:
   * `request.user` reflects the user row as it was fetched at the START of
   * this request (JwtStrategy runs before the handler), so on the exact
   * request that CHANGES preferences.language (e.g. PATCH .../profile with
   * a new language), the DB value is still the OLD one — only the header
   * (which the frontend updates synchronously the instant the user picks a
   * new language, before Save is even clicked) reflects what they're
   * actually looking at right now. Every other request has the two in sync
   * anyway (login sets ngx-translate's language from the same preference),
   * so this ordering costs nothing outside that one edge case. Never
   * throws — an unrecognized/missing value just falls through. */
  resolveRequestLanguage(user?: UserEntity | null, headerLang?: string): string {
    return headerLang || (user as any)?.preferences?.language || this.defaultLangCode;
  }

  // ── Admin CRUD ───────────────────────────────────────────────────────────

  async findAll(filters: {
    category?: string;
    search?: string;
    includeInactive?: boolean;
  }): Promise<SystemMessageEntity[]> {
    const query = this.repo.createQueryBuilder('m');
    if (!filters.includeInactive) query.andWhere('m.isActive = true');
    if (filters.category) query.andWhere('m.category = :category', { category: filters.category });
    if (filters.search?.trim()) {
      query.andWhere('(m.code ILIKE :s OR m.description ILIKE :s OR m.texts::text ILIKE :s)', {
        s: `%${filters.search.trim()}%`,
      });
    }
    query.orderBy('m.category', 'ASC').addOrderBy('m.code', 'ASC');
    return query.getMany();
  }

  async categories(): Promise<string[]> {
    const rows = await this.repo
      .createQueryBuilder('m')
      .select('DISTINCT m.category', 'category')
      .orderBy('m.category', 'ASC')
      .getRawMany<{ category: string }>();
    return rows.map((r) => r.category);
  }

  private async assertHasDefaultLanguageText(texts: Record<string, string>) {
    const def = await this.platformLanguageService.getDefault();
    if (!texts?.[def.code]?.trim()) {
      throw new CodedBadRequestException(
        'SYSTEM.MESSAGE_DEFAULT_LANGUAGE_TEXT_REQUIRED',
        `A text for the platform's default language (${def.name}) is required.`,
        { name: def.name },
      );
    }
  }

  /** Next sequential number WITHIN `category` — see
   * SystemMessageEntity.messageNumber's doc comment. Admin-driven, low-
   * frequency writes, so a plain MAX+1 (no advisory lock) is an acceptable
   * risk profile — same as displayOrder elsewhere in this app. */
  private async nextMessageNumber(category: string): Promise<number> {
    const row = await this.repo
      .createQueryBuilder('m')
      .select('MAX(m.messageNumber)', 'max')
      .where('m.category = :category', { category })
      .getRawOne<{ max: number | null }>();
    return (row?.max ?? 0) + 1;
  }

  async create(dto: CreateSystemMessageDto, user: UserEntity): Promise<SystemMessageEntity> {
    const existing = await this.repo.findOne({ where: { code: dto.code } });
    if (existing) throw new CodedConflictException('SYSTEM.MESSAGE_CODE_EXISTS', `Message code '${dto.code}' already exists.`, { code: dto.code });
    await this.assertHasDefaultLanguageText(dto.texts);
    const messageNumber = await this.nextMessageNumber(dto.category);
    const entity = this.repo.create({ ...dto, messageNumber, createdBy: user.id, updatedBy: user.id });
    const saved = await this.repo.save(entity);
    await this.refreshCache();
    return saved;
  }

  /** `code` is immutable once created — see the entity's doc comment. */
  async update(id: string, dto: UpdateSystemMessageDto, user: UserEntity): Promise<SystemMessageEntity> {
    const entity = await this.repo.findOne({ where: { id } });
    if (!entity) throw new CodedNotFoundException('SYSTEM.MESSAGE_NOT_FOUND', 'Message not found.');

    if (dto.code !== undefined && dto.code !== entity.code) {
      throw new CodedBadRequestException('SYSTEM.MESSAGE_CODE_IMMUTABLE', 'The message code cannot be changed once created.');
    }

    // Merge, don't replace — editing just one language's text must not
    // silently wipe every other language's text already saved.
    const mergedTexts = dto.texts ? { ...entity.texts, ...dto.texts } : entity.texts;
    if (dto.texts) await this.assertHasDefaultLanguageText(mergedTexts);

    Object.assign(entity, dto, { texts: mergedTexts });
    entity.updatedBy = user.id;
    const saved = await this.repo.save(entity);
    await this.refreshCache();
    return saved;
  }

  /** Removes ONE language's text, leaving every other language untouched —
   * blocked for the platform's default language, same reasoning as
   * ReferenceListService.removeLabel(). */
  async removeText(id: string, code: string, user: UserEntity): Promise<SystemMessageEntity> {
    const entity = await this.repo.findOne({ where: { id } });
    if (!entity) throw new CodedNotFoundException('SYSTEM.MESSAGE_NOT_FOUND', 'Message not found.');

    const def = await this.platformLanguageService.getDefault();
    if (code === def.code) {
      throw new CodedBadRequestException(
        'SYSTEM.MESSAGE_CANNOT_REMOVE_DEFAULT_LANGUAGE',
        `Cannot remove the platform's default language (${def.name}) — every message must keep at least this one text.`,
        { name: def.name },
      );
    }
    if (!(code in entity.texts)) {
      throw new CodedNotFoundException('SYSTEM.MESSAGE_TEXT_NOT_FOUND', `This message has no text for language '${code}'.`, { code });
    }

    const { [code]: _removed, ...remaining } = entity.texts;
    entity.texts = remaining;
    entity.updatedBy = user.id;
    const saved = await this.repo.save(entity);
    await this.refreshCache();
    return saved;
  }

  async toggleStatus(id: string, isActive: boolean, user: UserEntity): Promise<SystemMessageEntity> {
    const entity = await this.repo.findOne({ where: { id } });
    if (!entity) throw new CodedNotFoundException('SYSTEM.MESSAGE_NOT_FOUND', 'Message not found.');
    entity.isActive = isActive;
    entity.updatedBy = user.id;
    const saved = await this.repo.save(entity);
    await this.refreshCache();
    return saved;
  }

  async remove(id: string): Promise<{ success: true; message: string }> {
    const entity = await this.repo.findOne({ where: { id } });
    if (!entity) throw new CodedNotFoundException('SYSTEM.MESSAGE_NOT_FOUND', 'Message not found.');
    if (entity.isSystem) {
      throw new CodedForbiddenException(
        'SYSTEM.MESSAGE_SYSTEM_SEEDED_UNDELETABLE',
        `'${entity.code}' is a platform-seeded message relied on across the app and cannot be deleted. Deactivate it instead if it shouldn't be used anymore.`,
        { code: entity.code },
      );
    }
    await this.repo.remove(entity);
    await this.refreshCache();
    return { success: true, ...codedMessage('SYSTEM.MESSAGE_DELETED', `'${entity.code}' deleted.`, { code: entity.code }) };
  }
}
