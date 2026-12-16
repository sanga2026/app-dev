import { ApplicationConfig, importProvidersFrom, APP_INITIALIZER, isDevMode } from '@angular/core';
import { provideServiceWorker } from '@angular/service-worker';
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
import { AuthService } from './features/auth/auth.service';

// 🌐 Factory for Translation (NOW OFFLINE-PROOF)
export function HttpLoaderFactory(http: HttpClient): TranslateLoader {
  return {
    getTranslation: (lang: string): Observable<any> => {
      return http.get(`assets/i18n/${lang}.json`).pipe(
        catchError((err) => {
          console.warn(`⚠️ Could not load translations for ${lang} (Offline). Booting anyway.`, err);
          // Return an empty object so the app finishes booting and the Offline Modal can show!
          // (err is logged deliberately — a swallowed error here is the
          // hardest kind of bug to diagnose, since it's misreported as a
          // generic "Offline" state regardless of the real cause.)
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

    // Installable app: keeps the app's own files (not data) on the PC so it
    // opens fast on a slow line and can be installed from Chrome / Edge.
    // Off under `ng serve` so development always gets fresh code.
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      // Register straight away: the app keeps a live socket open, so it may
      // never become "stable", and offline work needs the worker in place.
      registrationStrategy: 'registerImmediately',
    }),

    // 🛡️ Pre-warms AuthService before anything else runs. Both HTTP-driven
    // initializers below fire in parallel and go through apiInterceptor,
    // which does inject(AuthService) — and the router's initial navigation
    // guards (guestGuard/authGuard) do the same. If AuthService's very
    // first construction happens to get re-entered from two of these call
    // sites in the same tick, Angular's own re-entrancy guard throws
    // NG0200 "Circular dependency detected for `_AuthService`" — not a
    // real graph cycle, just concurrent first-time resolution of the same
    // singleton. This initializer is listed first specifically so
    // AuthService is fully constructed and cached before any of the
    // others get a chance to request it.
    {
      provide: APP_INITIALIZER,
      useFactory: (auth: AuthService) => () => { void auth; },
      deps: [AuthService],
      multi: true
    },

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
        // Hindi is still a small fraction of English's key count (most of the
        // app has only ever been translated into English and Kannada). With
        // no fallback configured, ngx-translate showed the raw dotted KEY
        // ("DASHBOARD.CHARTS.LIVE") for anything missing in Hindi — worse for
        // a Hindi-reading user than seeing it in English. fallbackLang makes
        // any missing key resolve to English instead, so an incomplete
        // language degrades gracefully rather than leaking implementation
        // detail onto the screen.
        fallbackLang: 'en',
        loader: {
          provide: TranslateLoader,
          useFactory: HttpLoaderFactory,
          deps: [HttpClient]
        }
      })
    )
  ]
};