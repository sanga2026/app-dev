import { inject } from '@angular/core';
import { CanDeactivateFn, RouterStateSnapshot } from '@angular/router';
import { NavConfirmService } from '../services/nav-confirm.service';

/**
 * Asks before leaving a dashboard — but only when the way out was a click
 * on the dashboard itself (a tile, a chart point, a slice, a list row).
 * The sidebar and the back button go straight through.
 */
export const confirmDashboardLeaveGuard: CanDeactivateFn<unknown> = (
  _component, _current, _currentState, nextState?: RouterStateSnapshot,
) => {
  const svc = inject(NavConfirmService);
  if (!nextState || !svc.shouldConfirm()) return true;
  return svc.ask(nextState.url);
};
