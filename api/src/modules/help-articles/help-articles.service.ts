import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { HelpArticleEntity, HELP_CATEGORIES } from './entities/help-article.entity';
import { SaveHelpArticleDto } from './dto/help-article.dto';
import { UserEntity } from '../users/entities/user.entity';
import {
  CodedBadRequestException,
  CodedForbiddenException,
  CodedNotFoundException,
} from '../../common/utils/coded-exception.util';

const LANGS = ['en', 'kn', 'hi'];
const LIMIT = { title: 150, summary: 400, body: 60000 };

/** Who the user is, for the audience filter. */
function audiencesFor(user: UserEntity): string[] {
  if (!user.bankId) return ['ALL', 'PLATFORM', 'BANK', 'BRANCH'];
  if (!user.branchId) return ['ALL', 'BANK', 'BRANCH'];
  return ['ALL', 'BRANCH'];
}

@Injectable()
export class HelpArticlesService {
  constructor(@InjectRepository(HelpArticleEntity) private readonly repo: Repository<HelpArticleEntity>) {}

  /** The Help page list: standard articles plus the user's bank's own, searchable. */
  async list(user: UserEntity, opts: { q?: string; category?: string; includeDrafts?: boolean }) {
    const qb = this.repo.createQueryBuilder('a')
      .select(['a.id', 'a.bankId', 'a.slug', 'a.category', 'a.audience', 'a.title', 'a.summary', 'a.tags', 'a.sortOrder', 'a.isPublished', 'a.updatedAt'])
      .where('(a.bankId IS NULL' + (user.bankId ? ' OR a.bankId = :bank)' : ')'), { bank: user.bankId })
      .andWhere('a.audience IN (:...aud)', { aud: audiencesFor(user) });
    if (!opts.includeDrafts) qb.andWhere('a.isPublished = true');
    if (opts.category && (HELP_CATEGORIES as readonly string[]).includes(opts.category)) {
      qb.andWhere('a.category = :cat', { cat: opts.category });
    }
    const words = (opts.q ?? '').trim().slice(0, 100).split(/\s+/).filter((w) => w.length > 1).slice(0, 6);
    words.forEach((w, i) => {
      qb.andWhere(
        `(a.title::text ILIKE :w${i} OR a.summary::text ILIKE :w${i} OR a.body::text ILIKE :w${i} OR COALESCE(a.tags, '') ILIKE :w${i})`,
        { [`w${i}`]: `%${w.replace(/[%_\\]/g, (m) => '\\' + m)}%` },
      );
    });
    const rows = await qb.orderBy('a.sortOrder', 'ASC').addOrderBy('a.updatedAt', 'DESC').limit(300).getMany();
    return rows.map((r) => ({ ...r, own: !!r.bankId }));
  }

  /** One article by its web name: the bank's own copy wins over a standard one. */
  async get(user: UserEntity, slug: string, canWrite = false) {
    const rows = await this.repo.createQueryBuilder('a')
      .where('a.slug = :slug', { slug })
      .andWhere('(a.bankId IS NULL' + (user.bankId ? ' OR a.bankId = :bank)' : ')'), { bank: user.bankId })
      .andWhere('a.audience IN (:...aud)', { aud: audiencesFor(user) })
      .getMany();
    const a = rows.find((r) => r.bankId) ?? rows[0];
    const editable = canWrite && !!a && this.canEdit(user, a);
    if (!a || (!a.isPublished && !editable)) {
      throw new CodedNotFoundException('HELP.NOT_FOUND', 'This help article was not found.');
    }
    return { ...a, own: !!a.bankId, canEdit: editable };
  }

  /** The platform edits standard articles; a bank edits only its own. */
  private canEdit(user: UserEntity, a: HelpArticleEntity): boolean {
    return user.bankId ? a.bankId === user.bankId : a.bankId === null;
  }

  private clean(dto: SaveHelpArticleDto) {
    const pick = (o: Record<string, string> | undefined, max: number, field: string) => {
      const out: Record<string, string> = {};
      for (const l of LANGS) {
        const v = typeof o?.[l] === 'string' ? o[l].trim() : '';
        if (v.length > max) {
          throw new CodedBadRequestException('HELP.TOO_LONG', `The ${field} (${l}) is longer than ${max} characters.`, { field, lang: l, max });
        }
        if (v) out[l] = v;
      }
      return out;
    };
    const title = pick(dto.title, LIMIT.title, 'title');
    if (!title.en) throw new CodedBadRequestException('HELP.TITLE_REQUIRED', 'Give the article an English title.');
    return {
      slug: dto.slug, category: dto.category, audience: dto.audience ?? 'ALL',
      title, summary: pick(dto.summary, LIMIT.summary, 'summary'), body: pick(dto.body, LIMIT.body, 'text'),
      tags: dto.tags?.trim() || null, sortOrder: dto.sortOrder ?? 100, isPublished: dto.isPublished ?? true,
    };
  }

  async create(user: UserEntity, dto: SaveHelpArticleDto) {
    const data = this.clean(dto);
    const bankId = user.bankId ?? null;
    const clash = await this.repo.createQueryBuilder('a').where('a.slug = :s', { s: data.slug })
      .andWhere(bankId ? 'a.bankId = :b' : 'a.bankId IS NULL', { b: bankId }).getCount();
    if (clash) throw new CodedBadRequestException('HELP.SLUG_TAKEN', 'Another article already uses this web name.');
    return this.repo.save(this.repo.create({ ...data, bankId, createdById: user.id, updatedById: user.id }));
  }

  async update(user: UserEntity, id: string, dto: SaveHelpArticleDto) {
    const a = await this.repo.findOne({ where: { id } });
    if (!a) throw new CodedNotFoundException('HELP.NOT_FOUND', 'This help article was not found.');
    if (!this.canEdit(user, a)) {
      throw new CodedForbiddenException('HELP.STANDARD_READ_ONLY', 'Standard articles are written by the platform. Add your own article instead.');
    }
    const data = this.clean(dto);
    if (data.slug !== a.slug) {
      const clash = await this.repo.createQueryBuilder('x').where('x.slug = :s', { s: data.slug }).andWhere('x.id <> :id', { id })
        .andWhere(a.bankId ? 'x.bankId = :b' : 'x.bankId IS NULL', { b: a.bankId }).getCount();
      if (clash) throw new CodedBadRequestException('HELP.SLUG_TAKEN', 'Another article already uses this web name.');
    }
    await this.repo.update(id, { ...data, updatedById: user.id });
    return this.repo.findOne({ where: { id } });
  }

  async remove(user: UserEntity, id: string) {
    const a = await this.repo.findOne({ where: { id } });
    if (!a) throw new CodedNotFoundException('HELP.NOT_FOUND', 'This help article was not found.');
    if (!this.canEdit(user, a)) {
      throw new CodedForbiddenException('HELP.STANDARD_READ_ONLY', 'Standard articles are written by the platform. Add your own article instead.');
    }
    await this.repo.delete(id);
    return { deleted: true };
  }
}
