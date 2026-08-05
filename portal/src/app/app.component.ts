import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import { OfflineModalComponent } from './shared/components/modals/offline-modal/offline-modal.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, OfflineModalComponent, ToastModule],
  providers: [MessageService],
  templateUrl: './app.component.html',
})
export class AppComponent { 
  constructor() {
    const translate = inject(TranslateService);

    // Register available languages and set the pre-login/no-preference
    // fallback. AuthService.initializeStates() is the authoritative source
    // once a saved user preference exists — but depending on DI timing
    // (an APP_INITIALIZER can instantiate AuthService, and thus run its
    // language restore, before or after this constructor), it can resolve
    // either before or after this runs. Only defaulting to 'en' when no
    // language has been set yet means whichever one runs first "wins"
    // correctly, instead of this constructor unconditionally clobbering a
    // language AuthService may have already restored.
    translate.addLangs(['en', 'kn', 'hi']);
    translate.setDefaultLang('en');
    if (!translate.currentLang) {
      translate.use('en');
    }
  }
}