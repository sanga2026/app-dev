import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { DeploymentService } from '../../../core/services/deployment.service';
import { SystemLicenceComponent } from './tabs/system-licence/system-licence.component';
import { SystemUpdatesComponent } from './tabs/system-updates/system-updates.component';
import { SystemBackupsComponent } from './tabs/system-backups/system-backups.component';
import { SystemSupportComponent } from './tabs/system-support/system-support.component';

type SystemTab = 'licence' | 'updates' | 'backups' | 'support';

/**
 * SYSTEM — the bank's own server (docs/on-premise.md).
 *
 * Licence file, updates (online check or a package from a USB stick),
 * backups (and the copy on the backup disk), and the support file to send
 * to the provider. Bank admin on an office server; platform team anywhere.
 * The tab is mirrored in the URL (?tab=) so the licence banner can link
 * straight to it.
 */
@Component({
  selector: 'app-system',
  standalone: true,
  imports: [CommonModule, TranslateModule, SystemLicenceComponent, SystemUpdatesComponent, SystemBackupsComponent, SystemSupportComponent],
  templateUrl: './system.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SystemComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  readonly deployment = inject(DeploymentService);

  readonly tabs: { id: SystemTab; label: string; icon: string }[] = [
    { id: 'licence', label: 'SYSTEM.TABS.LICENCE', icon: 'pi-verified' },
    { id: 'updates', label: 'SYSTEM.TABS.UPDATES', icon: 'pi-download' },
    { id: 'backups', label: 'SYSTEM.TABS.BACKUPS', icon: 'pi-database' },
    { id: 'support', label: 'SYSTEM.TABS.SUPPORT', icon: 'pi-question-circle' },
  ];
  readonly tab = signal<SystemTab>('licence');

  ngOnInit(): void {
    this.route.queryParamMap.subscribe((q) => {
      const t = q.get('tab') as SystemTab;
      this.tab.set(this.tabs.some((x) => x.id === t) ? t : 'licence');
    });
    if (!this.deployment.info()) this.deployment.load().subscribe();
  }

  setTab(t: SystemTab): void {
    this.router.navigate([], { queryParams: { tab: t }, queryParamsHandling: 'merge', replaceUrl: true });
  }
}
