export type CustomFieldEntityType = 'CUSTOMER';
export type CustomFieldDataType = 'TEXT' | 'NUMBER' | 'BOOLEAN' | 'DATE' | 'SELECT';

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
  /** UI-only: transient status-toggle spinner state, not part of the API payload. */
  isUpdating?: boolean;
}
