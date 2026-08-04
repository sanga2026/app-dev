import { DROPDOWN_OPTIONS } from '../constants/dropdown-options.constant';

/**
 * Raw roleType/role.role code -> translate key for DROPDOWN_VALUES.ROLE_TYPES.*
 * Falls back to the raw value itself for anything not in the map (e.g. a
 * bank-custom role slug), same convention as getBranchTypeLabel/getTierLabel.
 * Assign as `readonly roleTypeLabel = roleTypeLabel;` on a component and call
 * it from the template as `{{ roleTypeLabel(u.roleType) | translate }}`.
 */
export function roleTypeLabel(value: string | null | undefined): string {
  if (!value) return '';
  return DROPDOWN_OPTIONS.ROLE_TYPES.find((r) => r.value === value)?.label ?? value;
}
