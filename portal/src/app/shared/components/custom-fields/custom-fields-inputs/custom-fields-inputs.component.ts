import { ChangeDetectionStrategy, ChangeDetectorRef, Component, HostBinding, Input, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { Subject, takeUntil } from 'rxjs';
import { CustomFieldDefinition } from '../../../models/custom-field.model';
import { SearchSelectComponent } from '../../ui/search-select/search-select.component';
import { CF_MAX } from '../custom-fields.util';

/**
 * The inputs for a bank's custom fields, one per definition, inside a
 * "Custom fields" section. The parent owns the FormGroup (built with
 * buildCustomFieldsGroup) and sends it with its own save.
 */
@Component({
  selector: 'app-custom-fields-inputs',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, TranslateModule, SearchSelectComponent],
  templateUrl: './custom-fields-inputs.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CustomFieldsInputsComponent implements OnInit, OnDestroy {
  @Input({ required: true }) group!: FormGroup;
  @Input() defs: CustomFieldDefinition[] = [];
  /** Show the "Custom fields" heading above the inputs. */
  @Input() showHeading = true;

  /** No fields → no section and no gap from the host's margin. */
  @HostBinding('style.display') get hostDisplay(): string | null {
    return this.defs?.length ? null : 'none';
  }

  readonly max = CF_MAX;
  private cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();

  ngOnInit(): void {
    // Error text depends on touched/invalid; refresh it as the user types.
    this.group?.statusChanges.pipe(takeUntil(this.destroy$)).subscribe(() => this.cdr.markForCheck());
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  isChecked(def: CustomFieldDefinition, value: string): boolean {
    const v = this.group.get(def.fieldKey)?.value;
    return Array.isArray(v) && v.includes(value);
  }

  toggleChoice(def: CustomFieldDefinition, value: string): void {
    const ctrl = this.group.get(def.fieldKey);
    if (!ctrl) return;
    const cur: string[] = Array.isArray(ctrl.value) ? [...ctrl.value] : [];
    const i = cur.indexOf(value);
    if (i >= 0) cur.splice(i, 1); else cur.push(value);
    ctrl.setValue(cur);
    ctrl.markAsTouched();
    ctrl.markAsDirty();
  }

  /** The first problem with a field, as a translation key + params. */
  errorOf(def: CustomFieldDefinition): { key: string; params?: any } | null {
    const c = this.group.get(def.fieldKey);
    if (!c || !c.invalid || !(c.touched || c.dirty)) return null;
    const e = c.errors ?? {};
    if (e['required']) return { key: 'CUSTOM_FIELD_INPUTS.ERR_REQUIRED' };
    if (e['maxlength']) return { key: 'CUSTOM_FIELD_INPUTS.ERR_TOO_LONG', params: { max: e['maxlength'].requiredLength } };
    if (e['min']) return { key: 'CUSTOM_FIELD_INPUTS.ERR_MIN', params: { min: e['min'].min } };
    if (e['max']) return { key: 'CUSTOM_FIELD_INPUTS.ERR_MAX', params: { max: e['max'].max } };
    if (e['pattern']) {
      if (def.dataType === 'EMAIL') return { key: 'CUSTOM_FIELD_INPUTS.ERR_EMAIL' };
      if (def.dataType === 'PHONE') return { key: 'CUSTOM_FIELD_INPUTS.ERR_PHONE' };
      return { key: 'CUSTOM_FIELD_INPUTS.ERR_FORMAT' };
    }
    return { key: 'VALIDATION.INVALID_VALUE' };
  }

  trackByKey = (_: number, d: CustomFieldDefinition) => d.fieldKey;
}
