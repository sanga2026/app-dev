import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import { OfflineModalComponent } from './shared/components/modals/offline-modal/offline-modal.component';
import { AppUpdateBannerComponent } from './shared/components/app-update-banner/app-update-banner.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, OfflineModalComponent, ToastModule, AppUpdateBannerComponent],
  providers: [MessageService],
  templateUrl: './app.component.html',
})
export class AppComponent {
  // Available-languages registration + the pre-login/no-preference default
  // now happens in app.config.ts's initializePlatformLanguages
  // APP_INITIALIZER, sourced from the platform-managed language list
  // instead of a hardcoded array — it always completes (with a safe 'en'
  // fallback on error) before this component constructs.
}