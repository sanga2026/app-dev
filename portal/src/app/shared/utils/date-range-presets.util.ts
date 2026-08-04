// Period presets for report/statement downloads — mirrors what SBI/HDFC net
// banking offer on their own "Download Statement" screens (quick presets +
// a custom range), rather than a plain from/to picker with no shortcuts.
// India's financial year runs 1 Apr – 31 Mar, hence the FY-specific math.
export interface DateRangePresetOption {
  key: string;
  label: string;
}

export const DATE_RANGE_PRESETS: DateRangePresetOption[] = [
  { key: 'ALL', label: 'Full History' },
  { key: 'LAST_30_DAYS', label: 'Last 30 Days' },
  { key: 'LAST_3_MONTHS', label: 'Last 3 Months' },
  { key: 'LAST_6_MONTHS', label: 'Last 6 Months' },
  { key: 'CURRENT_FY', label: 'Current Financial Year' },
  { key: 'PREVIOUS_FY', label: 'Previous Financial Year' },
  { key: 'CUSTOM', label: 'Custom Range' },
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
