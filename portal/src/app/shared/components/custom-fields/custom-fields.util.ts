import { FormBuilder, FormGroup, ValidatorFn, Validators } from '@angular/forms';
import { CustomFieldDefinition } from '../../models/custom-field.model';

/** Same rules the server checks (CustomFieldsService), so most mistakes are caught on the form. */
export const CF_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const CF_PHONE = /^\+?[0-9][0-9 -]{5,18}[0-9]$/;
export const CF_MAX = { TEXT: 255, LONG_TEXT: 2000 } as const;

/** Active fields in their set order. */
export function activeDefs(defs: CustomFieldDefinition[] | null | undefined): CustomFieldDefinition[] {
  return (defs ?? []).filter((d) => d.isActive).sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0) || a.label.localeCompare(b.label));
}

function validatorsFor(def: CustomFieldDefinition): ValidatorFn[] {
  const v: ValidatorFn[] = [];
  if (def.isRequired) v.push(def.dataType === 'BOOLEAN' ? Validators.requiredTrue : Validators.required);
  switch (def.dataType) {
    case 'TEXT':
      v.push(Validators.maxLength(CF_MAX.TEXT));
      if (def.validationRegex) v.push(Validators.pattern(def.validationRegex));
      break;
    case 'LONG_TEXT': v.push(Validators.maxLength(CF_MAX.LONG_TEXT)); break;
    case 'EMAIL': v.push(Validators.pattern(CF_EMAIL), Validators.maxLength(254)); break;
    case 'PHONE': v.push(Validators.pattern(CF_PHONE)); break;
    case 'NUMBER':
      if (def.minValue !== null && def.minValue !== undefined) v.push(Validators.min(Number(def.minValue)));
      if (def.maxValue !== null && def.maxValue !== undefined) v.push(Validators.max(Number(def.maxValue)));
      break;
  }
  return v;
}

/** One control per field, filled from saved values when given. */
export function buildCustomFieldsGroup(fb: FormBuilder, defs: CustomFieldDefinition[], values?: Record<string, any> | null): FormGroup {
  const group: Record<string, any> = {};
  for (const def of defs) {
    let start: any = values?.[def.fieldKey];
    if (start === undefined || start === null) start = def.dataType === 'BOOLEAN' ? false : def.dataType === 'MULTI_SELECT' ? [] : '';
    if (def.dataType === 'DATE' && typeof start === 'string') start = start.slice(0, 10);
    group[def.fieldKey] = [start, validatorsFor(def)];
  }
  return fb.group(group);
}

/** What to send: numbers as numbers, empty values as null (the server clears them). */
export function customFieldsPayload(defs: CustomFieldDefinition[], raw: Record<string, any>, keepEmpty = false): Record<string, any> {
  const out: Record<string, any> = {};
  for (const def of defs) {
    let v = raw?.[def.fieldKey];
    const empty = v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
    if (empty) { if (keepEmpty) out[def.fieldKey] = null; continue; }
    if (def.dataType === 'NUMBER') v = Number(v);
    if (typeof v === 'string') v = def.dataType === 'LONG_TEXT' ? v : v.trim();
    out[def.fieldKey] = v;
  }
  return out;
}

/** A saved value as text for the page (choices show their label). */
export function customFieldDisplay(def: CustomFieldDefinition, raw: any, yes: string, no: string, locale?: string): string {
  if (raw === undefined || raw === null || raw === '' || (Array.isArray(raw) && raw.length === 0)) return '—';
  switch (def.dataType) {
    case 'BOOLEAN': return raw ? yes : no;
    case 'SELECT': return def.options?.find((o) => o.value === raw)?.label ?? String(raw);
    case 'MULTI_SELECT': return (Array.isArray(raw) ? raw : [raw]).map((x) => def.options?.find((o) => o.value === x)?.label ?? x).join(', ');
    case 'DATE': {
      const d = new Date(String(raw).length === 10 ? raw + 'T00:00:00' : raw);
      return isNaN(d.getTime()) ? String(raw) : d.toLocaleDateString(locale || 'en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    }
    case 'NUMBER': return Number(raw).toLocaleString('en-IN');
    default: return String(raw);
  }
}
