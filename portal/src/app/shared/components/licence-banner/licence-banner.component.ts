import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { DeploymentService } from '../../../core/services/deployment.service';
import { AuthService } from '../../../features/auth/auth.service';

/**
 * Office-server licence and update notices (docs/on-premise.md).
 *
 *  TRIAL     blue, quiet: days left in the trial (bank admin only, until 7 days left)
 *  EXPIRING  amber: licence ends on … (everyone, so staff can tell the manager)
 *  GRACE     orange: licence ended, saving still allowed until …
 *  EXPIRED   red: viewing and printing only; new work cannot be saved
 *  update    blue line for the bank admin: version X is ready / available
 *
 * Nothing is shown on cloud installations.
 */
@Component({
  selector: 'app-licence-banner',
  standalone: true,
  imports: [CommonModule, RouterModule, TranslateModule],
  templateUrl: './licence-banner.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LicenceBannerComponent {
  private deployment = inject(DeploymentService);
  private auth = inject(AuthService);

  readonly hidden = signal(sessionStorage.getItem('updateNoticeHidden') ?? '');

  readonly isAdmin = computed(() => {
    this.deployment.info(); // re-check after each refresh
    return this.auth.hasPermission('system-maintenance', 'update');
  });

  readonly licence = computed(() => {
    if (!this.deployment.isOnPremise()) return null;
    const l = this.deployment.licence();
    if (!l) return null;
    if (l.state === 'EXPIRING' || l.state === 'GRACE' || l.state === 'EXPIRED') return l;
    if (l.state === 'TRIAL' && (this.isAdmin() || (l.daysLeft ?? 99) <= 7)) return l;
    return null;
  });

  readonly update = computed(() => {
    const u = this.deployment.info()?.update;
    if (!this.deployment.isOnPremise() || !u || !this.isAdmin() || this.hidden() === u.latest) return null;
    return u;
  });

  hideUpdate(version: string): void {
    sessionStorage.setItem('updateNoticeHidden', version);
    this.hidden.set(version);
  }

  /** '2027-01-14' → '14 Jan 2027' */
  display(ymd: string | null): string {
    if (!ymd) return '';
    const d = new Date(ymd + 'T00:00:00');
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }
}
