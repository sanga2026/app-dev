/** Records a bank can add its own fields to. */
export type CustomFieldEntityType = 'CUSTOMER' | 'ACCOUNT' | 'LOAN' | 'USER';
export const CUSTOM_FIELD_ENTITY_TYPES: CustomFieldEntityType[] = ['CUSTOMER', 'ACCOUNT', 'LOAN', 'USER'];
export type CustomFieldDataType =
  | 'TEXT' | 'LONG_TEXT' | 'NUMBER' | 'BOOLEAN' | 'DATE'
  | 'SELECT' | 'MULTI_SELECT' | 'EMAIL' | 'PHONE';
export const CUSTOM_FIELD_DATA_TYPES: CustomFieldDataType[] = ['TEXT', 'LONG_TEXT', 'NUMBER', 'BOOLEAN', 'DATE', 'SELECT', 'MULTI_SELECT', 'EMAIL', 'PHONE'];

export interface CustomFieldOption {
  label: string;
  value: string;
}

export interface CustomFieldDefinition {
  id: string;
  bankId: string | null;
  entityType: CustomFieldEntityType;
  fieldKey: string;
  label: string;
  dataType: CustomFieldDataType;
  isRequired: boolean;
  options: CustomFieldOption[] | null;
  validationRegex: string | null;
  minValue: number | null;
  maxValue: number | null;
  displayOrder: number;
  isActive: boolean;
  /** Short hint shown under the field. */
  helpText?: string | null;
  /** UI-only: transient status-toggle spinner state, not part of the API payload. */
  isUpdating?: boolean;
}
