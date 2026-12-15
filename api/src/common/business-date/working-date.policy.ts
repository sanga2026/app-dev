import { toDateOnly } from './business-clock';

/** The permission resource that lets a role switch its sign-in to a past date. */
export const WORKING_DATE_RESOURCE = 'working-date';

/**
 * Who may work on a past date: a BRANCH user (someone with a branchId — the
 * people who actually keep a branch's books) whose role grants
 * working-date:update. Bank admins and platform staff never back-date; they
 * do not post a branch's day.
 */
export function canSwitchWorkingDate(user: any): boolean {
  if (!user?.branchId) return false;
  return user?.role?.permissions?.[WORKING_DATE_RESOURCE]?.update === true;
}

/**
 * The working date to apply to this request, re-checked every time: a role
 * that loses the permission mid-session falls straight back to today rather
 * than carrying on in the past.
 */
export function effectiveWorkingDate(user: any): string | null {
  const wd: string | null = user?.workingDate ?? null;
  if (!wd || !canSwitchWorkingDate(user)) return null;
  return wd < toDateOnly(new Date()) ? wd : null;
}
