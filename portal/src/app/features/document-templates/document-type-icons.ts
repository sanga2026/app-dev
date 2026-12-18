/** Icon and colour for each kind of document, shared by the list and designer. */
export const DOC_TYPE_ICONS: Record<string, { icon: string; tone: string }> = {
  PASSBOOK: { icon: 'pi-book', tone: 'bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400' },
  ACCOUNT_STATEMENT: { icon: 'pi-file-pdf', tone: 'bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-400' },
  LOAN_STATEMENT: { icon: 'pi-file', tone: 'bg-orange-50 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400' },
  ACCOUNT_SUMMARY: { icon: 'pi-th-large', tone: 'bg-primary-50 text-primary-600 dark:bg-primary-900/30 dark:text-primary-400' },
  INTEREST_CERTIFICATE: { icon: 'pi-percentage', tone: 'bg-violet-50 text-violet-600 dark:bg-violet-900/30 dark:text-violet-400' },
  FD_CERTIFICATE: { icon: 'pi-verified', tone: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400' },
  LOAN_INTEREST_CERTIFICATE: { icon: 'pi-percentage', tone: 'bg-fuchsia-50 text-fuchsia-600 dark:bg-fuchsia-900/30 dark:text-fuchsia-400' },
  BALANCE_CONFIRMATION: { icon: 'pi-check-circle', tone: 'bg-sky-50 text-sky-600 dark:bg-sky-900/30 dark:text-sky-400' },
  CUSTOMER_LETTER: { icon: 'pi-envelope', tone: 'bg-teal-50 text-teal-600 dark:bg-teal-900/30 dark:text-teal-400' },
  LEDGER_BALANCE_SHEET: { icon: 'pi-chart-pie', tone: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
  LEDGER_PROFIT_LOSS: { icon: 'pi-chart-line', tone: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
  LEDGER_TRIAL_BALANCE: { icon: 'pi-calculator', tone: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
  LEDGER_DAY_BOOK: { icon: 'pi-calendar', tone: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
  LEDGER_CASH_BANK: { icon: 'pi-wallet', tone: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
  LEDGER_CHART: { icon: 'pi-sitemap', tone: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
  LEDGER_ADJUSTMENTS: { icon: 'pi-sliders-h', tone: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
};
