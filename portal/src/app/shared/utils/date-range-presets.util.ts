// Period presets for report/statement downloads — mirrors what SBI/HDFC net
// banking offer on their own "Download Statement" screens (quick presets +
// a custom range), rather than a plain from/to picker with no shortcuts.
// India's financial year runs 1 Apr – 31 Mar, hence the FY-specific math.
export interface DateRangePresetOption {
  key: string;
  /** An i18n key (COMMON.DATE_PRESETS.*) — templates must apply `| translate`. */
  label: string;
}

export const DATE_RANGE_PRESETS: DateRangePresetOption[] = [
  { key: 'ALL', label: 'COMMON.DATE_PRESETS.FULL_HISTORY' },
  { key: 'LAST_30_DAYS', label: 'COMMON.DATE_PRESETS.LAST_30_DAYS' },
  { key: 'LAST_3_MONTHS', label: 'COMMON.DATE_PRESETS.LAST_3_MONTHS' },
  { key: 'LAST_6_MONTHS', label: 'COMMON.DATE_PRESETS.LAST_6_MONTHS' },
  { key: 'CURRENT_FY', label: 'COMMON.DATE_PRESETS.CURRENT_FY' },
  { key: 'PREVIOUS_FY', label: 'COMMON.DATE_PRESETS.PREVIOUS_FY' },
  { key: 'CUSTOM', label: 'COMMON.DATE_PRESETS.CUSTOM_RANGE' },
];

function toDateStr(d: Date): string {
  return d.toISOString().slice(0, 10);
}

// The financial year containing `asOf`, shifted back by `yearsAgo` FYs —
// e.g. yearsAgo=0 is the current FY, yearsAgo=1 is the previous one.
function financialYearStart(yearsAgo: number, asOf: Date): number {
  const fyStartCalendarYear = asOf.getMonth() >= 3 /* April */ ? asOf.getFullYear() : asOf.getFullYear() - 1;
  return fyStartCalendarYear - yearsAgo;
}

/** Resolves a preset key to a {dateFrom, dateTo} pair of yyyy-MM-dd strings (both null = no bound, meaning full history). CUSTOM is not resolvable here — the caller supplies its own dates for that one. */
export function resolveDateRangePreset(key: string, asOf: Date = new Date()): { dateFrom: string | null; dateTo: string | null } {
  const todayStr = toDateStr(asOf);
  switch (key) {
    case 'LAST_30_DAYS': {
      const from = new Date(asOf); from.setDate(from.getDate() - 30);
      return { dateFrom: toDateStr(from), dateTo: todayStr };
    }
    case 'LAST_3_MONTHS': {
      const from = new Date(asOf); from.setMonth(from.getMonth() - 3);
      return { dateFrom: toDateStr(from), dateTo: todayStr };
    }
    case 'LAST_6_MONTHS': {
      const from = new Date(asOf); from.setMonth(from.getMonth() - 6);
      return { dateFrom: toDateStr(from), dateTo: todayStr };
    }
    case 'CURRENT_FY': {
      const fyYear = financialYearStart(0, asOf);
      return { dateFrom: toDateStr(new Date(fyYear, 3, 1)), dateTo: todayStr };
    }
    case 'PREVIOUS_FY': {
      const fyYear = financialYearStart(1, asOf);
      return { dateFrom: toDateStr(new Date(fyYear, 3, 1)), dateTo: toDateStr(new Date(fyYear + 1, 2, 31)) };
    }
    case 'ALL':
    default:
      return { dateFrom: null, dateTo: null };
  }
}
