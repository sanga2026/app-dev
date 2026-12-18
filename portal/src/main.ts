import { bootstrapApplication } from '@angular/platform-browser';
import { registerLocaleData } from '@angular/common';
import localeEnIn from '@angular/common/locales/en-IN';
import { appConfig } from './app/app.config';
import { AppComponent } from './app/app.component';

// Indian digit grouping (₹12,34,567.89) for screens that ask for it with
// `| number:'1.2-2':'en-IN'` — the ledger first of all.
registerLocaleData(localeEnIn, 'en-IN');

bootstrapApplication(AppComponent, appConfig)
  .catch((err) => console.error(err));
