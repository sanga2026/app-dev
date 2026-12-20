import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { DocumentTemplateEntity } from './entities/document-template.entity';
import { DocumentTemplateDefaultEntity } from './entities/document-template-default.entity';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import {
  CodedBadRequestException,
  CodedForbiddenException,
  CodedNotFoundException,
} from '../../common/utils/coded-exception.util';
import { CreateDocumentTemplateDto, UpdateDocumentTemplateDto } from './dto/document-template.dto';
import { sanitizeLayout } from './document-layout';
import { renderDocument } from './document-render';
import {
  DOCUMENT_TYPE_INFO,
  DOCUMENT_TYPES,
  isPlatformOnlyType,
  DocumentType,
  FIELD_GROUPS,
  TABLES,
  sampleContext,
  CUSTOM_GROUP,
  customFieldKey,
} from './document-catalog';
import { FORMATS } from './document-layout';
import { FORMULA_FUNCTIONS } from './document-formula';
import { DocumentContextService, PrintRequest } from './document-context.service';

/**
 * Bank forms: standard forms from the platform (bankId NULL, read-only for
 * banks), each bank's own forms, and which form each bank prints per type.
 *
 * Who may do what (on top of the document-templates permission):
 *  - Platform staff manage the standard forms only — never a bank's own.
 *  - Bank staff manage their own bank's forms; a standard form can only be
 *    copied, never changed or deleted.
 */
@Injectable()
export class DocumentTemplatesService {
  constructor(
    @InjectRepository(DocumentTemplateEntity) private readonly repo: Repository<DocumentTemplateEntity>,
    @InjectRepository(DocumentTemplateDefaultEntity) private readonly defaults: Repository<DocumentTemplateDefaultEntity>,
    private readonly context: DocumentContextService,
  ) {}

  async catalog(user?: UserEntity) {
    const custom = await this.customGroup(user);
    const groups = Object.values(FIELD_GROUPS).map((g) => ({ key: g.key, label: g.label, fields: g.fields.map(({ key, label, kind, sample }) => ({ key, label, kind, sample })) }));
    if (custom.fields.length) groups.push({ key: custom.key, label: custom.label, fields: custom.fields.map(({ key, label, kind, sample }) => ({ key, label, kind, sample })) });
    return {
      types: DOCUMENT_TYPES.filter((t) => this.canSeeType(t, user)).map((t) => {
        const info = DOCUMENT_TYPE_INFO[t];
        return custom.fields.length && info.groups.includes('customer') ? { ...info, groups: [...info.groups, CUSTOM_GROUP] } : info;
      }),
      groups,
      tables: Object.values(TABLES).map((t) => ({ key: t.key, label: t.label, fields: t.fields.map(({ key, label, kind }) => ({ key, label, kind })), sampleRows: t.sampleRows })),
      formats: FORMATS,
      functions: FORMULA_FUNCTIONS,
    };
  }

  /** The bank's own customer fields as a value group (empty for the platform). */
  private async customGroup(user?: UserEntity) {
    const bankId = user && !TenantScope.isPlatformUser(user) ? user.bankId : null;
    const defs = await this.context.customFieldsFor(bankId);
    const kind = (t: string) => (t === 'NUMBER' ? 'number' : t === 'DATE' ? 'date' : 'text') as 'number' | 'date' | 'text';
    return {
      key: CUSTOM_GROUP,
      label: 'Your customer fields',
      fields: defs.map((d) => ({
        key: customFieldKey(d.fieldKey),
        label: d.label,
        kind: kind(d.dataType),
        sample: d.dataType === 'NUMBER' ? 10 : d.dataType === 'DATE' ? '2026-04-01' : d.options?.[0]?.label ?? `(${d.label})`,
      })),
    };
  }

  /** Sample values for the preview, with the bank's own customer fields. */
  private async sample(documentType: DocumentType, user?: UserEntity) {
    const ctx = sampleContext(documentType);
    for (const fld of (await this.customGroup(user)).fields) ctx.values[fld.key] = fld.sample;
    return ctx;
  }

  /** Standard forms + (for bank staff) their own bank's forms. */
  async list(user: UserEntity, documentType?: string) {
    const bankId = TenantScope.isPlatformUser(user) ? null : user.bankId;
    const where: any[] = [{ bankId: IsNull(), ...(documentType ? { documentType } : {}) }];
    if (bankId) where.push({ bankId, ...(documentType ? { documentType } : {}) });
    const rows = (await this.repo.find({ where, order: { documentType: 'ASC', bankId: 'DESC', name: 'ASC' }, take: 500 }))
      .filter((r) => this.canSeeType(r.documentType, user));
    const chosen = bankId ? await this.defaults.find({ where: { bankId } }) : [];
    return rows.map((r) => this.view(r, bankId, chosen));
  }

  async get(id: string, user: UserEntity) {
    const t = await this.findVisible(id, user);
    const bankId = TenantScope.isPlatformUser(user) ? null : user.bankId;
    const chosen = bankId ? await this.defaults.find({ where: { bankId } }) : [];
    return this.view(t, bankId, chosen);
  }

  async create(dto: CreateDocumentTemplateDto, user: UserEntity) {
    this.assertTypeForUser(dto.documentType, user);
    const platform = TenantScope.isPlatformUser(user);
    const bankId = platform ? null : user.bankId;
    if (!platform && !bankId) throw new CodedForbiddenException('DOCUMENTS.NO_BANK', 'Only bank or platform staff can make forms.');
    const row = this.repo.create({
      bankId,
      code: null,
      name: dto.name.trim(),
      description: dto.description?.trim() || null,
      documentType: dto.documentType,
      layout: sanitizeLayout(dto.layout),
      isDefault: false,
      isActive: true,
      createdById: user.id,
      updatedById: user.id,
    });
    const saved = await this.repo.save(row);
    if (platform && dto.isDefault) await this.makeStandardDefault(saved);
    return this.get(saved.id, user);
  }

  async update(id: string, dto: UpdateDocumentTemplateDto, user: UserEntity) {
    const t = await this.findEditable(id, user);
    if (dto.name !== undefined) t.name = dto.name.trim();
    if (dto.description !== undefined) t.description = dto.description?.trim() || null;
    if (dto.layout !== undefined) t.layout = sanitizeLayout(dto.layout);
    if (dto.isActive !== undefined) {
      if (!dto.isActive && t.bankId === null && t.isDefault) {
        throw new CodedBadRequestException('DOCUMENTS.DEFAULT_CANNOT_BE_OFF', 'Make another standard form the default before switching this one off.');
      }
      t.isActive = dto.isActive;
    }
    t.updatedById = user.id;
    await this.repo.save(t);
    if (t.bankId === null && dto.isDefault) await this.makeStandardDefault(t);
    return this.get(t.id, user);
  }

  async copy(id: string, name: string | undefined, user: UserEntity) {
    const src = await this.findVisible(id, user);
    this.assertTypeForUser(src.documentType, user);
    const platform = TenantScope.isPlatformUser(user);
    const bankId = platform ? null : user.bankId;
    const row = this.repo.create({
      bankId,
      code: null,
      name: (name?.trim() || `${src.name} (copy)`).slice(0, 150),
      description: src.description,
      documentType: src.documentType,
      layout: sanitizeLayout(src.layout),
      isDefault: false,
      isActive: true,
      copiedFromId: src.id,
      createdById: user.id,
      updatedById: user.id,
    });
    const saved = await this.repo.save(row);
    return this.get(saved.id, user);
  }

  async remove(id: string, user: UserEntity) {
    const t = await this.findEditable(id, user);
    if (t.bankId === null && t.isDefault) {
      throw new CodedBadRequestException('DOCUMENTS.DEFAULT_CANNOT_DELETE', 'This is the standard form for its type. Make another one the default first.');
    }
    if (t.bankId === null && t.code) {
      throw new CodedBadRequestException('DOCUMENTS.DELIVERED_CANNOT_DELETE', 'Forms delivered with the platform cannot be deleted. Switch it off instead.');
    }
    const inUse = await this.defaults.count({ where: { templateId: t.id } });
    if (inUse) {
      throw new CodedBadRequestException('DOCUMENTS.IN_USE', 'This form is chosen for printing. Choose another form for that page first.');
    }
    await this.repo.delete({ id: t.id });
    return { success: true };
  }

  /** Bank: which form prints for each document type. */
  async getDefaults(user: UserEntity) {
    const bankId = TenantScope.isPlatformUser(user) ? null : user.bankId;
    const standard = await this.repo.find({ where: { bankId: IsNull(), isDefault: true } });
    const chosen = bankId ? await this.defaults.find({ where: { bankId } }) : [];
    return DOCUMENT_TYPES.filter((t) => this.canSeeType(t, user)).map((type) => {
      const own = chosen.find((c) => c.documentType === type);
      const std = standard.find((s) => s.documentType === type);
      return { documentType: type, label: DOCUMENT_TYPE_INFO[type].label, templateId: own?.templateId ?? std?.id ?? null, standardTemplateId: std?.id ?? null, chosenByBank: !!own };
    });
  }

  async setDefault(documentType: string, templateId: string | null | undefined, user: UserEntity) {
    if (TenantScope.isPlatformUser(user)) {
      if (!templateId) throw new CodedBadRequestException('DOCUMENTS.TEMPLATE_REQUIRED', 'Choose the standard form to use.');
      const t = await this.findEditable(templateId, user);
      if (t.documentType !== documentType) throw new CodedBadRequestException('DOCUMENTS.TYPE_MISMATCH', 'That form is for a different kind of document.');
      await this.makeStandardDefault(t);
      return this.getDefaults(user);
    }
    this.assertTypeForUser(documentType, user);
    const bankId = user.bankId as string;
    if (!templateId) {
      await this.defaults.delete({ bankId, documentType });
      return this.getDefaults(user);
    }
    const t = await this.findVisible(templateId, user);
    if (t.documentType !== documentType) throw new CodedBadRequestException('DOCUMENTS.TYPE_MISMATCH', 'That form is for a different kind of document.');
    if (!t.isActive) throw new CodedBadRequestException('DOCUMENTS.INACTIVE', 'Switch this form on before choosing it.');
    // The platform's own default needs no choice saved: the bank then follows
    // whatever the platform makes the default later.
    if (t.bankId === null && t.isDefault) {
      await this.defaults.delete({ bankId, documentType });
      return this.getDefaults(user);
    }
    const existing = await this.defaults.findOne({ where: { bankId, documentType } });
    if (existing) {
      existing.templateId = t.id;
      existing.updatedById = user.id;
      await this.defaults.save(existing);
    } else {
      await this.defaults.save(this.defaults.create({ bankId, documentType, templateId: t.id, updatedById: user.id }));
    }
    return this.getDefaults(user);
  }

  /** PDF of any layout with sample values — the designer's preview. */
  async previewLayout(documentType: DocumentType, layout: unknown, user?: UserEntity) {
    const clean = sanitizeLayout(layout);
    return renderDocument(clean, await this.sample(documentType, user), { title: `${DOCUMENT_TYPE_INFO[documentType].label} (preview)` });
  }

  async previewTemplate(id: string, user: UserEntity) {
    const t = await this.findVisible(id, user);
    return renderDocument(sanitizeLayout(t.layout), await this.sample(t.documentType as DocumentType, user), { title: `${t.name} (preview)` });
  }

  /**
   * The form a bank prints for this type: an explicit choice, else its own
   * choice, else the standard default. Null when no form exists at all.
   */
  async resolveTemplate(bankId: string, documentType: DocumentType, templateId?: string | null) {
    // The platform's own forms (its invoice) always print the platform's standard form.
    if (isPlatformOnlyType(documentType)) {
      if (templateId) {
        const t = await this.repo.findOne({ where: { id: templateId, bankId: IsNull() } });
        if (!t || t.documentType !== documentType) throw new CodedNotFoundException('DOCUMENTS.TEMPLATE_NOT_FOUND', 'Form not found.');
        return t;
      }
      return this.repo.findOne({ where: { bankId: IsNull(), documentType, isDefault: true, isActive: true } });
    }
    if (templateId) {
      const t = await this.repo.findOne({ where: [{ id: templateId, bankId }, { id: templateId, bankId: IsNull() }] });
      if (!t || t.documentType !== documentType) throw new CodedNotFoundException('DOCUMENTS.TEMPLATE_NOT_FOUND', 'Form not found.');
      return t;
    }
    const own = await this.defaults.findOne({ where: { bankId, documentType } });
    if (own) {
      const t = await this.repo.findOne({ where: { id: own.templateId } });
      if (t?.isActive) return t;
    }
    return this.repo.findOne({ where: { bankId: IsNull(), documentType, isDefault: true, isActive: true } });
  }

  /** Real document for a record, printed with the bank's chosen form. */
  async print(bankId: string, documentType: DocumentType, req: PrintRequest & { templateId?: string }, user: UserEntity) {
    TenantScope.assertBankAccess(user, bankId, 'this bank');
    const template = await this.resolveTemplate(bankId, documentType, req.templateId);
    if (!template) throw new CodedNotFoundException('DOCUMENTS.NO_FORM', 'No form is set up for this document yet.');
    const { ctx, title, fileName } = await this.context.build(documentType, bankId, { ...req, language: formLanguage(template.layout) }, user);
    const pdf = await renderDocument(sanitizeLayout(template.layout), ctx, { title });
    return { pdf, fileName };
  }

  // ── helpers ───────────────────────────────────────────────────────────

  /** Bank staff never see the platform's own forms (its invoice); the platform sees all. */
  private canSeeType(type: string, user?: UserEntity) {
    return !isPlatformOnlyType(type) || !user || TenantScope.isPlatformUser(user);
  }

  private assertTypeForUser(type: string, user: UserEntity) {
    if (!this.canSeeType(type, user)) {
      throw new CodedForbiddenException('DOCUMENTS.PLATFORM_FORM', 'This form belongs to the platform. Banks can print it but not copy or change it.');
    }
  }

  private view(t: DocumentTemplateEntity, viewerBankId: string | null, chosen: DocumentTemplateDefaultEntity[]) {
    const standard = t.bankId === null;
    const inUse = viewerBankId
      ? chosen.some((c) => c.templateId === t.id) || (standard && t.isDefault && !chosen.some((c) => c.documentType === t.documentType))
      : standard && t.isDefault;
    return {
      id: t.id,
      code: t.code,
      name: t.name,
      description: t.description,
      documentType: t.documentType,
      documentLabel: DOCUMENT_TYPE_INFO[t.documentType as DocumentType]?.label ?? t.documentType,
      isStandard: standard,
      isDefault: t.isDefault,
      isActive: t.isActive,
      inUse,
      editable: viewerBankId ? t.bankId === viewerBankId : standard,
      copiedFromId: t.copiedFromId,
      layout: t.layout,
      updatedAt: t.updatedAt,
    };
  }

  private async findVisible(id: string, user: UserEntity) {
    const t = await this.repo.findOne({ where: { id } });
    const bankId = TenantScope.isPlatformUser(user) ? null : user.bankId;
    if (!t || (t.bankId !== null && t.bankId !== bankId)) {
      throw new CodedNotFoundException('DOCUMENTS.TEMPLATE_NOT_FOUND', 'Form not found.');
    }
    return t;
  }

  private async findEditable(id: string, user: UserEntity) {
    const t = await this.findVisible(id, user);
    const platform = TenantScope.isPlatformUser(user);
    if (platform ? t.bankId !== null : t.bankId === null) {
      throw new CodedForbiddenException(
        platform ? 'DOCUMENTS.BANK_FORM_READ_ONLY' : 'DOCUMENTS.STANDARD_READ_ONLY',
        platform ? "A bank's own forms can only be changed by that bank." : 'Standard forms cannot be changed. Make a copy and change the copy.',
      );
    }
    return t;
  }

  private async makeStandardDefault(t: DocumentTemplateEntity) {
    await this.repo.update({ bankId: IsNull(), documentType: t.documentType }, { isDefault: false });
    await this.repo.update({ id: t.id }, { isDefault: true, isActive: true });
  }
}

/**
 * The language a form is written in, so the words the system fills in
 * (sides, statuses, head names) match the form's own wording. A layout may say
 * so itself (page.language); otherwise its text decides: a form written in
 * Kannada or Devanagari script is a Kannada or Hindi form.
 */
export function formLanguage(layout: any): 'en' | 'kn' | 'hi' {
  const said = layout?.page?.language;
  if (said === 'kn' || said === 'hi' || said === 'en') return said;
  const text = JSON.stringify(layout?.blocks ?? []);
  const kn = (text.match(/[\u0C80-\u0CFF]/g) ?? []).length;
  const hi = (text.match(/[\u0900-\u097F]/g) ?? []).length;
  if (!kn && !hi) return 'en';
  return kn >= hi ? 'kn' : 'hi';
}
