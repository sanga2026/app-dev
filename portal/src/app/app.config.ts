import { ApplicationConfig, importProvidersFrom, APP_INITIALIZER } from '@angular/core';
import { provideRouter } from '@angular/router';
import { routes } from './app.routes';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { TranslateModule, TranslateLoader, TranslateService } from '@ngx-translate/core';
import { apiInterceptor } from './core/interceptors/api.interceptor';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { MessageService } from 'primeng/api';
import { catchError, map, Observable, of } from 'rxjs';
import { GlobalSettingsService } from './core/services/global-settings.service';
import { PlatformLanguageService } from './core/services/platform-language.service';

// 🌐 Factory for Translation (NOW OFFLINE-PROOF)
export function HttpLoaderFactory(http: HttpClient): TranslateLoader {
  return {
    getTranslation: (lang: string): Observable<any> => {
      return http.get(`assets/i18n/${lang}.json`).pipe(
        catchError(() => {
          console.warn(`⚠️ Could not load translations for ${lang} (Offline). Booting anyway.`);
          // Return an empty object so the app finishes booting and the Offline Modal can show!
          return of({}); 
        })
      );
    }
  };
}

// 🚀 Factory for Global Settings Initialization
export function initializeGlobalSettings(settingsService: GlobalSettingsService) {
  return () => settingsService.loadSettings().pipe(
    catchError((err) => {
      console.error('Failed to load global settings during initialization', err);
      return of(null);
    })
  );
}

// 🌐 Registers ngx-translate's available languages from the platform-managed
// list (Platform Settings > Languages) instead of a hardcoded array — the
// GET is public (see platform-language.controller.ts) specifically so this
// can run before any login exists. Falls back to a minimal 'en'-only
// registration if the request fails (offline, DB down at boot, ...) so the
// app still boots instead of hard-failing on a language lookup.
//
// AuthService.initializeStates() may resolve a saved user language
// preference before or after this (APP_INITIALIZER ordering isn't
// guaranteed relative to other services' own async init) — only defaulting
// when nothing has been set yet means whichever finishes first wins
// correctly, instead of this unconditionally clobbering a language
// AuthService may have already restored.
export function initializePlatformLanguages(
  languageService: PlatformLanguageService,
  translate: TranslateService,
) {
  return () => languageService.getAll().pipe(
    map((languages) => {
      const codes = languages.length ? languages.map((l) => l.code) : ['en'];
      translate.addLangs(codes);
      const def = languages.find((l) => l.isDefault)?.code ?? 'en';
      translate.setDefaultLang(def);
      if (!translate.currentLang) translate.use(def);
    }),
    catchError((err) => {
      console.error('Failed to load platform languages during initialization', err);
      translate.addLangs(['en']);
      translate.setDefaultLang('en');
      if (!translate.currentLang) translate.use('en');
      return of(null);
    }),
  );
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(routes),
    provideHttpClient(withInterceptors([apiInterceptor])), 
    provideAnimationsAsync(),
    MessageService, 
    
    // 🛡️ Global Settings Initializer
    {
      provide: APP_INITIALIZER,
      useFactory: initializeGlobalSettings,
      deps: [GlobalSettingsService],
      multi: true
    },

    // 🌐 Platform Languages Initializer — must run after TranslateService
    // exists (registered by TranslateModule.forRoot below), so this
    // provider is declared after it in the array. Angular resolves
    // APP_INITIALIZER deps via DI regardless of provider array order, but
    // TranslateModule.forRoot must still be present somewhere in this list.
    {
      provide: APP_INITIALIZER,
      useFactory: initializePlatformLanguages,
      deps: [PlatformLanguageService, TranslateService],
      multi: true
    },

    importProvidersFrom(
      TranslateModule.forRoot({
        // 🚀 FIXED: Replaced the deprecated 'defaultLanguage' with 'defaultLanguage' removed. 
        // We now use 'defaultLanguage' removed to fix the console warning. 
        // (If you still get warnings, you can set `fallbackLang: 'en'` instead)
        loader: {
          provide: TranslateLoader,
          useFactory: HttpLoaderFactory,
          deps: [HttpClient]
        }
      })
    )
  ]
};