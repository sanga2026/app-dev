/**
 * Scrolls a form's first invalid control into view and focuses it, so a user
 * submitting a long form doesn't just see a generic "please fix errors" state
 * with no idea which field (possibly off-screen, below the fold in a scrollable
 * modal) is actually the problem.
 *
 * Call this AFTER `form.markAllAsTouched()` — Angular applies the `ng-invalid`
 * class synchronously, so the selector below will find the right element on
 * the same tick.
 */
export function scrollToFirstInvalidField(container: HTMLElement | null | undefined): void {
  if (!container) return;

  // PrimeNG components (p-dropdown, p-calendar, etc.) put ng-invalid on their
  // custom host element rather than a native input, so match broadly on any
  // element carrying both a formControlName/formcontrolname binding and the
  // invalid class, not just <input>/<select>/<textarea>.
  const invalidEl = container.querySelector<HTMLElement>(
    '.ng-invalid[formcontrolname], .ng-invalid[formControlName]'
  );
  if (!invalidEl) return;

  invalidEl.scrollIntoView({ behavior: 'smooth', block: 'center' });

  const focusable = invalidEl.matches('input, select, textarea')
    ? invalidEl
    : invalidEl.querySelector<HTMLElement>('input, select, textarea');
  // Wait for the smooth scroll to roughly finish before stealing focus, so the
  // page doesn't jump again right as it settles.
  if (focusable) setTimeout(() => focusable.focus(), 300);
}

/**
 * Resets a scrollable container to its top — used when a multi-step modal
 * advances to a new step, so the next step always opens at its own top
 * (matching where its first field is) instead of carrying over whatever
 * scroll position the previous, possibly longer, step was left at.
 */
export function scrollContainerToTop(container: HTMLElement | null | undefined): void {
  container?.scrollTo({ top: 0, behavior: 'auto' });
}
