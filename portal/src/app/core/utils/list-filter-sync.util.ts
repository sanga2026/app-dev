import { ActivatedRoute, Router } from '@angular/router';

/**
 * Keeps a list page's filters (search text, status/type tabs, bank/branch
 * pickers, etc.) mirrored into the URL's query params, so they survive both:
 *  - Navigating into a detail page and back (BackButtonComponent uses
 *    Location.back(), which restores the exact URL — filters included —
 *    as long as it was written there before the detail page was opened).
 *  - A hard page refresh (the filters are literally part of the current URL).
 *
 * Call `readListFilters()` once in ngOnInit before the first fetch, and call
 * `writeListFilters()` every time a filter changes (search input, status
 * button, bank/branch dropdown, ...). Falsy/empty/"ALL" values are omitted
 * from the URL entirely, so a default/cleared filter doesn't clutter it.
 */

const OMIT_VALUES = new Set(['', 'ALL', null, undefined]);

export function readListFilters(route: ActivatedRoute): Record<string, string> {
  const qp = route.snapshot.queryParams;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(qp)) {
    if (typeof v === 'string') out[k] = v;
  }
  return out;
}

export function writeListFilters(
  router: Router,
  route: ActivatedRoute,
  params: Record<string, string | number | null | undefined>,
): void {
  const queryParams: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(params)) {
    queryParams[k] = OMIT_VALUES.has(v as any) ? null : String(v);
  }
  router.navigate([], {
    relativeTo: route,
    queryParams,
    queryParamsHandling: 'merge',
    replaceUrl: true,
  });
}
