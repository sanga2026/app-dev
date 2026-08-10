import {
  Injectable,
  Logger,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, FindOptionsWhere } from 'typeorm';
import {
  CustomFieldDefinitionEntity,
  CustomFieldEntityType,
  CustomFieldDataType,
} from './entities/custom-field-definition.entity';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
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
      throw new BadRequestException(
        `'${pattern}' is not a valid regular expression.`,
      );
    }
  }

  // 📝 CREATE — Super Admin creates a global template (bankId null),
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
      throw new ConflictException(
        `A custom field '${sanitizedKey}' already exists for ${dto.entityType}.`,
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

  // 📊 FIND ALL — global templates + this bank's own fields (Super Admin sees everything)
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
    if (!field) throw new NotFoundException('Custom field not found.');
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
      throw new ForbiddenException(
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
      throw new BadRequestException(
        `Security Policy: ${lockedFields.join(', ')} cannot be changed after the field is created. Delete and recreate it instead.`,
      );
    }

    Object.assign(field, dto);
    field.updatedBy = user.id;
    return await this.repo.save(field);
  }

  async remove(id: string, user: UserEntity) {
    const field = await this.findOne(id, user);

    if (field.bankId === null && !TenantScope.isPlatformUser(user)) {
      throw new ForbiddenException(
        'Global custom field templates cannot be deleted.',
      );
    }

    await this.repo.remove(field);
    return {
      success: true,
      message: `Custom field '${field.fieldKey}' deleted.`,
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
        throw new BadRequestException(
          `Unknown custom field '${key}'. It is not defined for your institution.`,
        );
      }
    }

    for (const def of definitions) {
      const value = values[def.fieldKey];
      const isMissing = value === undefined || value === null || value === '';

      if (def.isRequired && isMissing) {
        throw new BadRequestException(
          `Custom field '${def.label}' is required.`,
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
          throw new BadRequestException(
            `Custom field '${def.label}' must be text.`,
          );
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
            throw new BadRequestException(
              `Custom field '${def.label}' has a misconfigured format rule — contact your administrator.`,
            );
          }
          if (!matches) {
            throw new BadRequestException(
              `Custom field '${def.label}' is not in the expected format.`,
            );
          }
        }
        break;

      case CustomFieldDataType.NUMBER: {
        const num = Number(value);
        if (Number.isNaN(num)) {
          throw new BadRequestException(
            `Custom field '${def.label}' must be a number.`,
          );
        }
        if (
          def.minValue !== null &&
          def.minValue !== undefined &&
          num < Number(def.minValue)
        ) {
          throw new BadRequestException(
            `Custom field '${def.label}' must be at least ${def.minValue}.`,
          );
        }
        if (
          def.maxValue !== null &&
          def.maxValue !== undefined &&
          num > Number(def.maxValue)
        ) {
          throw new BadRequestException(
            `Custom field '${def.label}' must be at most ${def.maxValue}.`,
          );
        }
        break;
      }

      case CustomFieldDataType.BOOLEAN:
        if (typeof value !== 'boolean') {
          throw new BadRequestException(
            `Custom field '${def.label}' must be true or false.`,
          );
        }
        break;

      case CustomFieldDataType.DATE:
        if (Number.isNaN(Date.parse(value))) {
          throw new BadRequestException(
            `Custom field '${def.label}' must be a valid date.`,
          );
        }
        break;

      case CustomFieldDataType.SELECT: {
        const allowed = (def.options || []).map((o) => o.value);
        if (!allowed.includes(value)) {
          throw new BadRequestException(
            `Custom field '${def.label}' must be one of: ${allowed.join(', ')}.`,
          );
        }
        break;
      }
    }
  }
}
