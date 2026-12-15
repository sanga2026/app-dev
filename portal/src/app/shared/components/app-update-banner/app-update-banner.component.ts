import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { AppInstallService } from '../../../core/services/app-install.service';

/**
 * "A new version is ready" bar. Shown once a deployed update has finished
 * downloading in the background. The user picks the moment to reload, so a
 * teller in the middle of a deposit is never interrupted; "Later" hides the
 * bar until the next update arrives (the new version also loads by itself
 * the next time the app is opened).
 */
@Component({
  selector: 'app-update-banner',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './app-update-banner.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppUpdateBannerComponent {
  readonly appInstall = inject(AppInstallService);
  readonly dismissed = signal(false);
  readonly reloading = signal(false);

  reload(): void {
    this.reloading.set(true);
    void this.appInstall.applyUpdate();
  }
}
