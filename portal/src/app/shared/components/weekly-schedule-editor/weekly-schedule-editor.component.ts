import { Component, forwardRef, ChangeDetectorRef, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, NG_VALUE_ACCESSOR, ControlValueAccessor } from '@angular/forms';

export interface DaySchedule {
  isOpen: boolean;
  openTime?: string;   // HH:mm, 24-hour
  closeTime?: string;  // HH:mm, 24-hour
}
export type DayOfWeek = 'MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY' | 'SUNDAY';
export type WeeklySchedule = Record<DayOfWeek, DaySchedule>;

const DEFAULT_WEEKDAY: DaySchedule = { isOpen: true, openTime: '09:00', closeTime: '17:00' };
const DEFAULT_SCHEDULE: WeeklySchedule = {
  MONDAY: { ...DEFAULT_WEEKDAY }, TUESDAY: { ...DEFAULT_WEEKDAY }, WEDNESDAY: { ...DEFAULT_WEEKDAY },
  THURSDAY: { ...DEFAULT_WEEKDAY }, FRIDAY: { ...DEFAULT_WEEKDAY },
  SATURDAY: { isOpen: true, openTime: '09:00', closeTime: '13:00' },
  SUNDAY: { isOpen: false },
};

/**
 * Per-day branch operating hours picker — one row per weekday with an
 * "Open" toggle and, when open, from/to time inputs. Implements
 * ControlValueAccessor so it drops straight into a reactive form via
 * `formControlName="weeklySchedule"`, same as any built-in control.
 */
@Component({
  selector: 'app-weekly-schedule-editor',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{
    provide: NG_VALUE_ACCESSOR,
    useExisting: forwardRef(() => WeeklyScheduleEditorComponent),
    multi: true,
  }],
  template: `
<div class="space-y-2">
  <div *ngFor="let day of days" class="flex items-center gap-3 py-1.5">
    <label class="flex items-center gap-2 w-32 shrink-0 cursor-pointer select-none">
      <input type="checkbox" [checked]="value[day.key].isOpen"
             (change)="onOpenToggle(day.key, $event)"
             [disabled]="disabled"
             class="w-4 h-4 rounded accent-primary-600" />
      <span class="text-sm font-semibold text-slate-700 dark:text-slate-300">{{ day.label }}</span>
    </label>

    <ng-container *ngIf="value[day.key].isOpen; else closedLabel">
      <input type="time" [value]="value[day.key].openTime"
             (change)="onTimeChange(day.key, 'openTime', $event)"
             [disabled]="disabled"
             class="!py-1.5 !text-sm w-32" />
      <span class="text-xs text-slate-400">to</span>
      <input type="time" [value]="value[day.key].closeTime"
             (change)="onTimeChange(day.key, 'closeTime', $event)"
             [disabled]="disabled"
             class="!py-1.5 !text-sm w-32" />
    </ng-container>
    <ng-template #closedLabel>
      <span class="text-xs text-slate-400 italic">Closed</span>
    </ng-template>
  </div>
</div>
  `,
})
export class WeeklyScheduleEditorComponent implements ControlValueAccessor {
  readonly cdr = inject(ChangeDetectorRef);

  readonly days: { key: DayOfWeek; label: string }[] = [
    { key: 'MONDAY',    label: 'Monday' },
    { key: 'TUESDAY',   label: 'Tuesday' },
    { key: 'WEDNESDAY', label: 'Wednesday' },
    { key: 'THURSDAY',  label: 'Thursday' },
    { key: 'FRIDAY',    label: 'Friday' },
    { key: 'SATURDAY',  label: 'Saturday' },
    { key: 'SUNDAY',    label: 'Sunday' },
  ];

  value: WeeklySchedule = structuredClone(DEFAULT_SCHEDULE);
  disabled = false;

  private onChange: (v: WeeklySchedule) => void = () => {};
  private onTouched: () => void = () => {};

  writeValue(v: WeeklySchedule | null | undefined): void {
    this.value = v && Object.keys(v).length === 7 ? v : structuredClone(DEFAULT_SCHEDULE);
    this.cdr.markForCheck();
  }
  registerOnChange(fn: (v: WeeklySchedule) => void): void { this.onChange = fn; }
  registerOnTouched(fn: () => void): void { this.onTouched = fn; }
  setDisabledState(isDisabled: boolean): void { this.disabled = isDisabled; this.cdr.markForCheck(); }

  onOpenToggle(day: DayOfWeek, event: Event) {
    const isOpen = (event.target as HTMLInputElement).checked;
    this.value = {
      ...this.value,
      [day]: isOpen
        ? { isOpen: true, openTime: this.value[day].openTime || '09:00', closeTime: this.value[day].closeTime || '17:00' }
        : { isOpen: false },
    };
    this.emit();
  }

  onTimeChange(day: DayOfWeek, field: 'openTime' | 'closeTime', event: Event) {
    const val = (event.target as HTMLInputElement).value;
    this.value = { ...this.value, [day]: { ...this.value[day], [field]: val } };
    this.emit();
  }

  private emit() {
    this.onChange(this.value);
    this.onTouched();
    this.cdr.markForCheck();
  }
}
