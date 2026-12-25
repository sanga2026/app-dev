import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormGroup } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { USER_DUTIES, UserDuty, dutyAllowed } from '../../../utils/user-duties.util';

/**
 * The duty ticks (loan / KYC / voucher / adjustment approver, Pigmy
 * collector, can be a manager) as switch cards. A duty the role can't do is
 * locked with the permission it needs; a tick already on that the role can't
 * back is flagged and can only be switched off.
 * Edit mode: pass `form` (controls named by flag). View mode: pass `values`.
 */
@Component({
  selector: 'app-user-duties',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './user-duties.component.html',
})
export class UserDutiesComponent {
  @Input() form: FormGroup | null = null;
  @Input() values: any = null;
  @Input() rolePermissions: any = null;

  readonly duties = USER_DUTIES;

  get editing(): boolean { return !!this.form; }

  isOn(d: UserDuty): boolean {
    return this.form ? !!this.form.get(d.flag)?.value : !!this.values?.[d.flag];
  }
  allowed(d: UserDuty): boolean { return dutyAllowed(d, this.rolePermissions); }
  /** On, but the role can't do the work. */
  mismatch(d: UserDuty): boolean { return this.isOn(d) && !this.allowed(d); }
  /** Can be switched: allowed, or on (so it can be switched off). */
  canToggle(d: UserDuty): boolean { return this.editing && (this.allowed(d) || this.isOn(d)); }

  toggle(d: UserDuty) {
    if (!this.canToggle(d)) return;
    const c = this.form!.get(d.flag);
    c?.setValue(!c.value);
    c?.markAsDirty();
  }

  get onCount(): number { return this.duties.filter(d => this.isOn(d)).length; }
}
