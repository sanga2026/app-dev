import { Injectable, Logger } from '@nestjs/common';
import {
  CodedNotFoundException,
  CodedForbiddenException,
  CodedBadRequestException,
  CodedConflictException,
} from '../../common/utils/coded-exception.util';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, FindOptionsWhere, Raw } from 'typeorm';
import {
  CustomFieldDefinitionEntity,
  CustomFieldEntityType,
  CustomFieldDataType,
} from './entities/custom-field-definition.entity';
import { UserEntity } from '../users/entities/user.entity';
import { CustomerEntity } from '../customers/entities/customer.entity';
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
    @InjectRepository(CustomerEntity)
    private readonly customerRepo: Repository<CustomerEntity>,
    private readonly systemLogging: SystemLoggingService,
  ) {}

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

    // No real DB FK exists — a submitted value just lives as a key in the
    // target record's `metadata` JSONB bag (validateSubmittedValues()
    // is the only thing that ever checks fieldKey against a live
    // definition, and only at write time). Without this check, deleting a
    // definition silently strands every record still holding a value under
    // that key — same referential-integrity-guard pattern as every other
    // parent-delete in the app. Only CUSTOMER exists as an entityType today
    // (see CustomFieldEntityType) — extend this switch if that ever grows.
    if (field.entityType === CustomFieldEntityType.CUSTOMER) {
      const inUse = await this.customerRepo.count({
        where: { metadata: Raw((alias) => `${alias} ? :key`, { key: field.fieldKey }) },
      });
      if (inUse > 0) {
        throw new CodedConflictException(
          'CUSTOM_FIELDS.IN_USE',
          `Cannot delete custom field '${field.fieldKey}' — ${inUse} customer record(s) still hold a value for it. Deactivate it instead if it shouldn't be collected anymore.`,
          { key: field.fieldKey, count: inUse },
        );
      }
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
      const isMissing = value === undefined || value === null || value === '';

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

  private assertValueMatchesType(
    def: CustomFieldDefinitionEntity,
    value: any,
  ): void {
    switch (def.dataType) {
      case CustomFieldDataType.TEXT:
        if (typeof value !== 'string') {
          throw new CodedBadRequestException('CUSTOM_FIELDS.MUST_BE_TEXT', `Custom field '${def.label}' must be text.`, { label: def.label });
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
        if (Number.isNaN(Date.parse(value))) {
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
