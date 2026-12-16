import { Component, inject } from '@angular/core';
import { OfflineService } from './core/offline/offline.service';
import { RouterOutlet } from '@angular/router';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import { AppUpdateBannerComponent } from './shared/components/app-update-banner/app-update-banner.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, ToastModule, AppUpdateBannerComponent],
  providers: [MessageService],
  templateUrl: './app.component.html',
})
export class AppComponent {
  constructor() {
    // Offline mode: watch the connection and send waiting entries.
    inject(OfflineService).start();
  }

  // Available-languages registration + the pre-login/no-preference default
  // now happens in app.config.ts's initializePlatformLanguages
  // APP_INITIALIZER, sourced from the platform-managed language list
  // instead of a hardcoded array — it always completes (with a safe 'en'
  // fallback on error) before this component constructs.
}