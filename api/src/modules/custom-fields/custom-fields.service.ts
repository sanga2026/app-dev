import { Injectable, Logger } from '@nestjs/common';
import {
  CodedNotFoundException,
  CodedForbiddenException,
  CodedBadRequestException,
  CodedConflictException,
} from '../../common/utils/coded-exception.util';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, FindOptionsWhere, DataSource } from 'typeorm';
import {
  CustomFieldDefinitionEntity,
  CustomFieldEntityType,
  CustomFieldDataType,
} from './entities/custom-field-definition.entity';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { codedMessage } from '../../common/utils/coded-message.util';
import { CreateCustomFieldDefinitionDto } from './dto/create-custom-field-definition.dto';
import { UpdateCustomFieldDefinitionDto } from './dto/update-custom-field-definition.dto';
import { SystemLoggingService } from '../system-logs/system-logging.service';

@Injectable()
export class CustomFieldsService {
  private readonly logger = new Logger(CustomFieldsService.name);

  constructor(
    @InjectRepository(CustomFieldDefinitionEntity)
    private readonly repo: Repository<CustomFieldDefinitionEntity>,
    private readonly systemLogging: SystemLoggingService,
    private readonly dataSource: DataSource,
  ) {}

  /** Where each record type keeps its custom values (table, jsonb column). */
  private static readonly STORAGE: Record<string, { table: string; column: string; noun: string }> = {
    CUSTOMER: { table: 'customers', column: 'metadata', noun: 'customer' },
    ACCOUNT: { table: 'accounts', column: 'customFields', noun: 'account' },
    LOAN: { table: 'loan_applications', column: 'customFields', noun: 'loan' },
    USER: { table: 'users', column: 'customFields', noun: 'user' },
  };

  /** Records of this type (in this bank, or all banks for a platform
   *  template) that still hold a value for the key. */
  private async countInUse(field: CustomFieldDefinitionEntity): Promise<number> {
    const st = CustomFieldsService.STORAGE[field.entityType];
    if (!st) return 0;
    const params: any[] = [field.fieldKey];
    let sql = `SELECT COUNT(*)::int AS n FROM "${st.table}" WHERE "${st.column}" ? $1`;
    if (field.bankId) {
      params.push(field.bankId);
      sql += ` AND "bankId" = $2`;
    }
    // A platform template (no bank) is used across every bank, which the
    // caller's own view would hide.
    const rows = field.bankId
      ? await this.dataSource.query(sql, params)
      : await this.dataSource.query(`SELECT custom_field_in_use_count($1, $2) AS n`, [field.entityType, field.fieldKey]);
    return Number(rows?.[0]?.n ?? 0);
  }

  /** Fire-and-forget System Log capture — mirrors the identical helper
   * already proven in BranchesService/RolesService/etc. */
  private logSecurityEvent(params: {
    message: string;
    operation: string;
    requester: UserEntity;
    context?: Record<string, unknown>;
  }): void {
    this.systemLogging
      .logError({
        severity: 'WARNING',
        category: 'BUSINESS_LOGIC',
        message: params.message,
        operation: params.operation,
        bankId: params.requester.bankId ?? null,
        branchId: params.requester.branchId ?? null,
        userId: params.requester.id,
        statusCode: 403,
        context: params.context,
      })
      .catch(() => {});
  }

  // Catches an unusable pattern (e.g. "(unclosed") at definition time,
  // rather than only discovering it later when it crashes every submission
  // that touches this field — see assertValueMatchesType()'s own try/catch
  // for the retroactive safety net covering rows saved before this existed.
  private assertValidRegex(pattern?: string | null): void {
    if (!pattern) return;
    try {
      new RegExp(pattern);
    } catch {
      throw new CodedBadRequestException(
        'CUSTOM_FIELDS.REGEX_INVALID',
        `'${pattern}' is not a valid regular expression.`,
        { pattern },
      );
    }
  }

  // 📝 CREATE — Platform Owner creates a global template (bankId null),
  // everyone else creates a field scoped to their own bank.
  async create(dto: CreateCustomFieldDefinitionDto, user: UserEntity) {
    this.assertValidRegex(dto.validationRegex);
    const targetBankId = TenantScope.resolveBankScope(user, null);
    const sanitizedKey = dto.fieldKey.trim();

    const existing = await this.repo.findOne({
      where: {
        bankId: targetBankId === null ? IsNull() : targetBankId,
        entityType: dto.entityType,
        fieldKey: sanitizedKey,
      },
    });
    if (existing) {
      throw new CodedConflictException(
        'CUSTOM_FIELDS.ALREADY_EXISTS',
        `A custom field '${sanitizedKey}' already exists for ${dto.entityType}.`,
        { key: sanitizedKey, entityType: dto.entityType },
      );
    }

    const field = this.repo.create({
      ...dto,
      fieldKey: sanitizedKey,
      bankId: targetBankId,
      createdBy: user.id,
    });
    return await this.repo.save(field);
  }

  // 📊 FIND ALL — global templates + this bank's own fields (Platform Owner sees everything)
  async findAll(entityType: CustomFieldEntityType, user: UserEntity) {
    const whereClause:
      | FindOptionsWhere<CustomFieldDefinitionEntity>
      | FindOptionsWhere<CustomFieldDefinitionEntity>[] =
      TenantScope.isPlatformUser(user)
        ? { entityType }
        : [
            { entityType, bankId: IsNull() },
            { entityType, bankId: user.bankId as string },
          ];

    return await this.repo.find({
      where: whereClause,
      order: { displayOrder: 'ASC', label: 'ASC' },
      // Defensive cap — admin-defined form fields per entity type,
      // realistically dozens; this guards against pathological growth, not a
      // paginated UI.
      take: 200,
    });
  }

  async findOne(id: string, user: UserEntity) {
    const field = await this.repo.findOne({ where: { id } });
    if (!field) throw new CodedNotFoundException('CUSTOM_FIELDS.NOT_FOUND', 'Custom field not found.');
    try {
      TenantScope.assertBankAccess(
        user,
        field.bankId,
        'a custom field belonging to another institution',
      );
    } catch (error) {
      this.logSecurityEvent({
        message: `Tenant bypass attempt: ${user.email} tried to access a custom field belonging to another institution.`,
        operation: 'CustomFieldsService.findOne',
        requester: user,
        context: { fieldId: id, fieldBankId: field.bankId },
      });
      throw error;
    }
    return field;
  }

  async update(
    id: string,
    dto: UpdateCustomFieldDefinitionDto,
    user: UserEntity,
  ) {
    this.assertValidRegex(dto.validationRegex);
    const field = await this.findOne(id, user);

    if (field.bankId === null && !TenantScope.isPlatformUser(user)) {
      throw new CodedForbiddenException(
        'CUSTOM_FIELDS.GLOBAL_TEMPLATE_IMMUTABLE',
        'Global custom field templates cannot be modified. Create a bank-specific field instead.',
      );
    }

    // entityType/fieldKey/dataType are immutable after creation — see
    // UpdateCustomFieldDefinitionDto's own doc comment for why this check
    // lives here instead of an OmitType at the DTO layer.
    const lockedFields = (['entityType', 'fieldKey', 'dataType'] as const).filter(
      (key) => (dto as any)[key] !== undefined && (dto as any)[key] !== field[key],
    );
    if (lockedFields.length > 0) {
      throw new CodedBadRequestException(
        'CUSTOM_FIELDS.IMMUTABLE_FIELDS',
        `Security Policy: ${lockedFields.join(', ')} cannot be changed after the field is created. Delete and recreate it instead.`,
        { fields: lockedFields.join(', ') },
      );
    }

    Object.assign(field, dto);
    field.updatedBy = user.id;
    return await this.repo.save(field);
  }

  async remove(id: string, user: UserEntity) {
    const field = await this.findOne(id, user);

    if (field.bankId === null && !TenantScope.isPlatformUser(user)) {
      throw new CodedForbiddenException(
        'CUSTOM_FIELDS.GLOBAL_TEMPLATE_UNDELETABLE',
        'Global custom field templates cannot be deleted.',
      );
    }

    // No real DB FK exists — a value lives as a key in the record's jsonb
    // bag. Deleting a definition that records still use would strand those
    // values, so refuse and point to Deactivate instead.
    const inUse = await this.countInUse(field);
    if (inUse > 0) {
      throw new CodedConflictException(
        'CUSTOM_FIELDS.IN_USE',
        `Cannot delete custom field '${field.fieldKey}' — ${inUse} record(s) still hold a value for it. Deactivate it instead if it shouldn't be collected anymore.`,
        { key: field.fieldKey, count: inUse },
      );
    }

    await this.repo.remove(field);
    return {
      success: true,
      ...codedMessage('CUSTOM_FIELDS.DELETED', `Custom field '${field.fieldKey}' deleted.`, { key: field.fieldKey }),
    };
  }

  async updateStatus(id: string, isActive: boolean, user: UserEntity) {
    const field = await this.findOne(id, user);
    field.isActive = isActive;
    field.updatedBy = user.id;
    return await this.repo.save(field);
  }

  /**
   * 🛡️ THE DYNAMIC VALIDATOR
   * Loads every active field definition visible to this bank (global + bank-specific)
   * and validates the submitted key/value bag against it:
   *  - Unknown keys are rejected (whitelist — no arbitrary data smuggled in).
   *  - Required fields must be present.
   *  - Each value is type/format-checked against its definition.
   * This is the server-side enforcement point; the frontend renders fields from
   * the same definitions but a raw API call cannot bypass any of this.
   */
  async validateSubmittedValues(
    bankId: string | null,
    entityType: CustomFieldEntityType,
    submitted: Record<string, any> | undefined | null,
  ): Promise<void> {
    const definitions = await this.repo.find({
      where: [
        { entityType, bankId: IsNull(), isActive: true },
        ...(bankId ? [{ entityType, bankId, isActive: true }] : []),
      ],
    });

    const byKey = new Map(definitions.map((d) => [d.fieldKey, d]));
    const values = submitted ?? {};

    // Whitelist: every submitted key must be a known, active field
    for (const key of Object.keys(values)) {
      if (!byKey.has(key)) {
        throw new CodedBadRequestException(
          'CUSTOM_FIELDS.UNKNOWN_FIELD',
          `Unknown custom field '${key}'. It is not defined for your institution.`,
          { key },
        );
      }
    }

    for (const def of definitions) {
      const value = values[def.fieldKey];
      const isMissing = CustomFieldsService.isEmpty(value);

      if (def.isRequired && isMissing) {
        throw new CodedBadRequestException(
          'CUSTOM_FIELDS.REQUIRED',
          `Custom field '${def.label}' is required.`,
          { label: def.label },
        );
      }
      if (isMissing) continue;

      this.assertValueMatchesType(def, value);
    }
  }

  /**
   * For edits: checks only the fields being sent, keeps values of fields
   * that were since switched off, drops keys sent as null/'' (cleared),
   * then checks required fields over the merged result. Returns the bag
   * to save.
   */
  async mergeAndValidate(
    bankId: string | null,
    entityType: CustomFieldEntityType,
    existing: Record<string, any> | null | undefined,
    patch: Record<string, any> | null | undefined,
  ): Promise<Record<string, any>> {
    const definitions = await this.repo.find({
      where: [
        { entityType, bankId: IsNull(), isActive: true },
        ...(bankId ? [{ entityType, bankId, isActive: true }] : []),
      ],
    });
    const byKey = new Map(definitions.map((d) => [d.fieldKey, d]));
    const merged: Record<string, any> = { ...(existing ?? {}) };
    for (const [key, value] of Object.entries(patch ?? {})) {
      const cleared = CustomFieldsService.isEmpty(value);
      const def = byKey.get(key);
      if (!def) {
        // Clearing a switched-off field is fine; setting one is not.
        if (cleared && key in merged) { delete merged[key]; continue; }
        throw new CodedBadRequestException(
          'CUSTOM_FIELDS.UNKNOWN_FIELD',
          `Unknown custom field '${key}'. It is not defined for your institution.`,
          { key },
        );
      }
      if (cleared) { delete merged[key]; continue; }
      merged[key] = CustomFieldsService.normalise(def, value);
      this.assertValueMatchesType(def, merged[key]);
    }
    for (const def of definitions) {
      if (def.isRequired && CustomFieldsService.isEmpty(merged[def.fieldKey])) {
        throw new CodedBadRequestException(
          'CUSTOM_FIELDS.REQUIRED',
          `Custom field '${def.label}' is required.`,
          { label: def.label },
        );
      }
    }
    return merged;
  }

  /** For new records: same checks, returns the cleaned bag to save. */
  async cleanForCreate(
    bankId: string | null,
    entityType: CustomFieldEntityType,
    submitted: Record<string, any> | null | undefined,
  ): Promise<Record<string, any>> {
    return this.mergeAndValidate(bankId, entityType, {}, submitted);
  }

  private static isEmpty(v: any): boolean {
    return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
  }

  /** Trim text; turn number strings into numbers. */
  private static normalise(def: CustomFieldDefinitionEntity, v: any): any {
    if (typeof v === 'string' && def.dataType !== CustomFieldDataType.LONG_TEXT) v = v.trim();
    if (def.dataType === CustomFieldDataType.NUMBER && typeof v === 'string' && v !== '' && !Number.isNaN(Number(v))) return Number(v);
    if (def.dataType === CustomFieldDataType.EMAIL && typeof v === 'string') return v.toLowerCase();
    return v;
  }

  private assertValueMatchesType(
    def: CustomFieldDefinitionEntity,
    value: any,
  ): void {
    switch (def.dataType) {
      case CustomFieldDataType.LONG_TEXT:
        if (typeof value !== 'string') {
          throw new CodedBadRequestException('CUSTOM_FIELDS.MUST_BE_TEXT', `Custom field '${def.label}' must be text.`, { label: def.label });
        }
        if (value.length > 2000) {
          throw new CodedBadRequestException('CUSTOM_FIELDS.TOO_LONG', `Custom field '${def.label}' can be at most ${2000} characters.`, { label: def.label, max: 2000 });
        }
        break;

      case CustomFieldDataType.EMAIL:
        if (typeof value !== 'string' || value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) {
          throw new CodedBadRequestException('CUSTOM_FIELDS.MUST_BE_EMAIL', `Custom field '${def.label}' must be a valid email address.`, { label: def.label });
        }
        break;

      case CustomFieldDataType.PHONE:
        if (typeof value !== 'string' || !/^\+?[0-9][0-9 -]{5,18}[0-9]$/.test(value)) {
          throw new CodedBadRequestException('CUSTOM_FIELDS.MUST_BE_PHONE', `Custom field '${def.label}' must be a valid phone number.`, { label: def.label });
        }
        break;

      case CustomFieldDataType.MULTI_SELECT: {
        const allowed = (def.options || []).map((o) => o.value);
        if (!Array.isArray(value) || value.length > allowed.length || value.some((x) => typeof x !== 'string' || !allowed.includes(x)) || new Set(value).size !== value.length) {
          throw new CodedBadRequestException(
            'CUSTOM_FIELDS.NOT_IN_ALLOWED_OPTIONS',
            `Custom field '${def.label}' must be one or more of: ${allowed.join(', ')}.`,
            { label: def.label, allowed: allowed.join(', ') },
          );
        }
        break;
      }

      case CustomFieldDataType.TEXT:
        if (typeof value !== 'string') {
          throw new CodedBadRequestException('CUSTOM_FIELDS.MUST_BE_TEXT', `Custom field '${def.label}' must be text.`, { label: def.label });
        }
        if (value.length > 255) {
          throw new CodedBadRequestException('CUSTOM_FIELDS.TOO_LONG', `Custom field '${def.label}' can be at most ${255} characters.`, { label: def.label, max: 255 });
        }
        if (def.validationRegex) {
          // A syntactically-invalid regex saved onto the definition (e.g. an
          // admin typo like "(unclosed") must never crash every submission
          // that touches this field — `new RegExp()` throws synchronously
          // on bad patterns, so this is the one place that can turn into an
          // uncaught 500 for every ordinary customer create/update instead
          // of a validation error scoped to the field definition itself.
          let matches: boolean;
          try {
            matches = new RegExp(def.validationRegex).test(value);
          } catch {
            throw new CodedBadRequestException(
              'CUSTOM_FIELDS.MISCONFIGURED_FORMAT_RULE',
              `Custom field '${def.label}' has a misconfigured format rule — contact your administrator.`,
              { label: def.label },
            );
          }
          if (!matches) {
            throw new CodedBadRequestException(
              'CUSTOM_FIELDS.UNEXPECTED_FORMAT',
              `Custom field '${def.label}' is not in the expected format.`,
              { label: def.label },
            );
          }
        }
        break;

      case CustomFieldDataType.NUMBER: {
        const num = Number(value);
        if (Number.isNaN(num)) {
          throw new CodedBadRequestException('CUSTOM_FIELDS.MUST_BE_NUMBER', `Custom field '${def.label}' must be a number.`, { label: def.label });
        }
        if (
          def.minValue !== null &&
          def.minValue !== undefined &&
          num < Number(def.minValue)
        ) {
          throw new CodedBadRequestException(
            'CUSTOM_FIELDS.BELOW_MINIMUM',
            `Custom field '${def.label}' must be at least ${def.minValue}.`,
            { label: def.label, min: def.minValue },
          );
        }
        if (
          def.maxValue !== null &&
          def.maxValue !== undefined &&
          num > Number(def.maxValue)
        ) {
          throw new CodedBadRequestException(
            'CUSTOM_FIELDS.ABOVE_MAXIMUM',
            `Custom field '${def.label}' must be at most ${def.maxValue}.`,
            { label: def.label, max: def.maxValue },
          );
        }
        break;
      }

      case CustomFieldDataType.BOOLEAN:
        if (typeof value !== 'boolean') {
          throw new CodedBadRequestException('CUSTOM_FIELDS.MUST_BE_BOOLEAN', `Custom field '${def.label}' must be true or false.`, { label: def.label });
        }
        break;

      case CustomFieldDataType.DATE:
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value) || Number.isNaN(Date.parse(value))) {
          throw new CodedBadRequestException('CUSTOM_FIELDS.MUST_BE_DATE', `Custom field '${def.label}' must be a valid date.`, { label: def.label });
        }
        break;

      case CustomFieldDataType.SELECT: {
        const allowed = (def.options || []).map((o) => o.value);
        if (!allowed.includes(value)) {
          throw new CodedBadRequestException(
            'CUSTOM_FIELDS.NOT_IN_ALLOWED_OPTIONS',
            `Custom field '${def.label}' must be one of: ${allowed.join(', ')}.`,
            { label: def.label, allowed: allowed.join(', ') },
          );
        }
        break;
      }
    }
  }
}
