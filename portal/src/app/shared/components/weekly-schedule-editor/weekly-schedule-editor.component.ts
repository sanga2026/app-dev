import { Component, forwardRef, ChangeDetectorRef, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, NG_VALUE_ACCESSOR, ControlValueAccessor } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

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
  imports: [CommonModule, FormsModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{
    provide: NG_VALUE_ACCESSOR,
    useExisting: forwardRef(() => WeeklyScheduleEditorComponent),
    multi: true,
  }],
  templateUrl: './weekly-schedule-editor.component.html',
})
export class WeeklyScheduleEditorComponent implements ControlValueAccessor {
  readonly cdr = inject(ChangeDetectorRef);

  readonly days: { key: DayOfWeek; label: string }[] = [
    { key: 'MONDAY',    label: 'COMMON.DAYS.MONDAY' },
    { key: 'TUESDAY',   label: 'COMMON.DAYS.TUESDAY' },
    { key: 'WEDNESDAY', label: 'COMMON.DAYS.WEDNESDAY' },
    { key: 'THURSDAY',  label: 'COMMON.DAYS.THURSDAY' },
    { key: 'FRIDAY',    label: 'COMMON.DAYS.FRIDAY' },
    { key: 'SATURDAY',  label: 'COMMON.DAYS.SATURDAY' },
    { key: 'SUNDAY',    label: 'COMMON.DAYS.SUNDAY' },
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
