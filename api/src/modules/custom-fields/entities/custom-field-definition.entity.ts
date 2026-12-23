import { Entity, Column, Index, Unique } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';

// The entity this custom field attaches to. Add new values here as the
// extensibility pattern rolls out to more record types (loans, accounts, ...).
/** The records a bank can add its own fields to. Stored as text. */
export enum CustomFieldEntityType {
  CUSTOMER = 'CUSTOMER',
  ACCOUNT = 'ACCOUNT', // deposit accounts: savings, current, FD, RD, pigmy
  LOAN = 'LOAN', // loan applications and the loans they become
  USER = 'USER', // staff users
}

export enum CustomFieldDataType {
  TEXT = 'TEXT',
  NUMBER = 'NUMBER',
  BOOLEAN = 'BOOLEAN',
  DATE = 'DATE',
  SELECT = 'SELECT',
  MULTI_SELECT = 'MULTI_SELECT',
  LONG_TEXT = 'LONG_TEXT',
  EMAIL = 'EMAIL',
  PHONE = 'PHONE',
}

export interface CustomFieldOption {
  label: string;
  value: string;
}

/**
 * A single bank-defined (or platform-defined global template) custom field.
 * Drives both server-side validation of submitted values and dynamic form
 * rendering on the frontend — no code change needed to add a new field.
 */
@Entity('custom_field_definitions')
@Unique('UQ_CUSTOM_FIELD_TENANT_KEY', ['bankId', 'entityType', 'fieldKey'])
export class CustomFieldDefinitionEntity extends BaseBankingEntity {
  // NULL = platform-wide template (Platform Owner). UUID = bank-specific field.
  @Index()
  @Column({ type: 'uuid', nullable: true })
  bankId: string | null;

  @Index()
  @Column({ type: 'varchar', length: 30 })
  entityType: CustomFieldEntityType;

  // Machine key stored in the record's customFields JSON bag, e.g. "religion"
  @Column({ type: 'varchar', length: 50 })
  fieldKey: string;

  @Column({ type: 'varchar', length: 150 })
  label: string;

  @Column({ type: 'varchar', length: 20 })
  dataType: CustomFieldDataType;

  /** Short hint shown under the field on the form. */
  @Column({ type: 'varchar', length: 255, nullable: true })
  helpText: string | null;

  @Column({ type: 'boolean', default: false })
  isRequired: boolean;

  // Only meaningful for SELECT — the allowed {label, value} choices
  @Column({ type: 'jsonb', nullable: true })
  options: CustomFieldOption[] | null;

  // Only meaningful for TEXT — an additional format constraint
  @Column({ type: 'varchar', length: 255, nullable: true })
  validationRegex: string | null;

  // Only meaningful for NUMBER
  @Column({ type: 'numeric', nullable: true })
  minValue: number | null;

  @Column({ type: 'numeric', nullable: true })
  maxValue: number | null;

  @Column({ type: 'int', default: 0 })
  displayOrder: number;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;
}
