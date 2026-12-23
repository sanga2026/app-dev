import { ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges, inject, HostBinding } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject, finalize, takeUntil } from 'rxjs';
import { CustomFieldDefinition, CustomFieldEntityType } from '../../../models/custom-field.model';
import { CustomFieldsService } from '../../../services/custom-fields.service';
import { ModalShellComponent } from '../../ui/modal-shell/modal-shell.component';
import { ButtonComponent } from '../../ui/button/button.component';
import { CustomFieldsInputsComponent } from '../custom-fields-inputs/custom-fields-inputs.component';
import { activeDefs, buildCustomFieldsGroup, customFieldDisplay, customFieldsPayload } from '../custom-fields.util';
import { extractErrorMessage } from '../../../utils/error.util';

/**
 * "Custom fields" card for a record's detail page: shows the bank's own
 * fields and their values, with an Edit window that saves them.
 * Hidden when the bank has no fields for this record type and none are saved.
 */
@Component({
  selector: 'app-custom-fields-panel',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, TranslateModule, ModalShellComponent, ButtonComponent, CustomFieldsInputsComponent],
  templateUrl: './custom-fields-panel.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CustomFieldsPanelComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) entityType!: CustomFieldEntityType;
  /** The saved values ({ fieldKey: value }). */
  @Input() values: Record<string, any> | null | undefined;
  /** PATCH address that saves the values. Without it the card is read-only. */
  @Input() saveUrl: string | null = null;
  /** Body key for the values: 'values' for the custom-fields routes, 'metadata' for customers. */
  @Input() bodyKey = 'values';
  @Input() canEdit = true;
  /** Plain block (inside another card) instead of its own card. */
  @Input() embedded = false;
  /** The record's bank: only its fields (and platform ones) are shown —
   *  a platform user's list holds every bank's fields. */
  @Input() bankId: string | null | undefined;
  @Output() saved = new EventEmitter<Record<string, any>>();

  defs: CustomFieldDefinition[] = [];
  /** Values saved for fields that are now switched off. */
  offDefs: CustomFieldDefinition[] = [];
  editOpen = false;
  saving = false;
  error = '';
  form: FormGroup | null = null;

  private svc = inject(CustomFieldsService);
  private http = inject(HttpClient);
  private fb = inject(FormBuilder);
  private cdr = inject(ChangeDetectorRef);
  private translate = inject(TranslateService);
  private toast = inject(MessageService);
  private destroy$ = new Subject<void>();
  private all: CustomFieldDefinition[] = [];

  ngOnChanges(ch: SimpleChanges): void {
    if (ch['entityType']) {
      this.svc.getAll(this.entityType).pipe(takeUntil(this.destroy$)).subscribe({
        next: (d) => { this.all = d ?? []; this.split(); },
        error: () => { this.all = []; this.split(); },
      });
    } else if (ch['values'] || ch['bankId']) {
      this.split();
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private split(): void {
    const mine = this.bankId ? this.all.filter((d) => d.bankId === null || d.bankId === this.bankId) : this.all;
    this.defs = activeDefs(mine);
    const v = this.values ?? {};
    this.offDefs = mine.filter((d) => !d.isActive && v[d.fieldKey] !== undefined && v[d.fieldKey] !== null && v[d.fieldKey] !== '');
    this.cdr.markForCheck();
  }

  /** Shown only while the bank has at least one active field for this record
   *  type; with none (never added, or all switched off) the section is gone. */
  get visible(): boolean {
    return this.defs.length > 0;
  }

  /** Hide the host tag too, so its margin leaves no gap on the page. */
  @HostBinding('style.display') get hostDisplay(): string | null {
    return this.visible ? null : 'none';
  }

  get filledCount(): number {
    const v = this.values ?? {};
    return this.defs.filter((d) => customFieldDisplay(d, v[d.fieldKey], 'y', 'n') !== '—').length;
  }

  show(def: CustomFieldDefinition): string {
    return customFieldDisplay(def, this.values?.[def.fieldKey], this.translate.instant('COMMON.YES'), this.translate.instant('COMMON.NO'), this.translate.currentLang === 'en' ? 'en-IN' : this.translate.currentLang);
  }

  openEdit(): void {
    this.form = buildCustomFieldsGroup(this.fb, this.defs, this.values);
    this.error = '';
    this.editOpen = true;
    this.cdr.markForCheck();
  }

  save(): void {
    if (!this.form || !this.saveUrl) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.error = this.translate.instant('CUSTOM_FIELD_INPUTS.FIX_ERRORS');
      this.cdr.markForCheck();
      return;
    }
    const values = customFieldsPayload(this.defs, this.form.getRawValue(), true);
    this.saving = true;
    this.error = '';
    this.http.patch<any>(this.saveUrl, { [this.bodyKey]: values })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.saving = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          // custom-fields routes answer { customFields }; a customer save answers the customer.
          const next = res?.customFields !== undefined ? (res.customFields ?? {})
            : (res?.data?.metadata ?? res?.metadata ?? this.mergeLocal(values));
          this.values = next;
          this.split();
          this.editOpen = false;
          this.saved.emit(next);
          this.toast.add({ severity: 'success', summary: this.translate.instant('CUSTOM_FIELD_INPUTS.SAVED') });
        },
        error: (err) => { this.error = extractErrorMessage(err); },
      });
  }

  private mergeLocal(values: Record<string, any>): Record<string, any> {
    const out = { ...(this.values ?? {}) };
    for (const [k, v] of Object.entries(values)) { if (v === null) delete out[k]; else out[k] = v; }
    return out;
  }

  trackByKey = (_: number, d: CustomFieldDefinition) => d.fieldKey;
}
