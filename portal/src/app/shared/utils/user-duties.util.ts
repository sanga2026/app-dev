/**
 * A user's duty ticks. A tick only marks who may be picked for the work
 * (approval lists, the Pigmy app); the role must also allow it. Same list as
 * the API's USER_DUTIES — a tick the role can't back is refused there.
 */
export interface UserDuty {
  flag: 'isLoanApprover' | 'isKycApprover' | 'isVoucherApprover' | 'isAdjustmentApprover' | 'isPigmyCollector' | 'isManager';
  icon: string;
  label: string;
  hint: string;
  /** Permission the role needs; null = any role. */
  needs: [string, string] | null;
}

export const USER_DUTIES: UserDuty[] = [
  { flag: 'isLoanApprover', icon: 'pi-wallet', label: 'USER_ONBOARD_MODAL.IS_LOAN_APPROVER', hint: 'USER_ONBOARD_MODAL.IS_LOAN_APPROVER_HINT', needs: ['loans', 'approve'] },
  { flag: 'isKycApprover', icon: 'pi-id-card', label: 'USER_ONBOARD_MODAL.IS_KYC_APPROVER', hint: 'USER_ONBOARD_MODAL.IS_KYC_APPROVER_HINT', needs: ['customers', 'approve'] },
  { flag: 'isVoucherApprover', icon: 'pi-file-check', label: 'USER_ONBOARD_MODAL.IS_VOUCHER_APPROVER', hint: 'USER_ONBOARD_MODAL.IS_VOUCHER_APPROVER_HINT', needs: ['general-ledger', 'approveVoucher'] },
  { flag: 'isAdjustmentApprover', icon: 'pi-sliders-h', label: 'USER_ONBOARD_MODAL.IS_ADJUSTMENT_APPROVER', hint: 'USER_ONBOARD_MODAL.IS_ADJUSTMENT_APPROVER_HINT', needs: ['general-ledger', 'approveAdjustment'] },
  { flag: 'isPigmyCollector', icon: 'pi-mobile', label: 'USER_ONBOARD_MODAL.IS_PIGMY_COLLECTOR', hint: 'USER_ONBOARD_MODAL.IS_PIGMY_COLLECTOR_HINT', needs: ['accounting', 'create'] },
  { flag: 'isManager', icon: 'pi-sitemap', label: 'USER_ONBOARD_MODAL.IS_MANAGER', hint: 'USER_ONBOARD_MODAL.IS_MANAGER_HINT', needs: null },
];

function permsOf(p: any): any {
  if (typeof p === 'string') { try { return JSON.parse(p); } catch { return {}; } }
  return p ?? {};
}

/** Does the role allow this duty's work? */
export function dutyAllowed(duty: UserDuty, rolePermissions: any): boolean {
  if (!duty.needs) return true;
  const p = permsOf(rolePermissions);
  return p?.[duty.needs[0]]?.[duty.needs[1]] === true;
}

/** Default ticks for a newly chosen role: on where the role does the work (the person can still untick). */
export function defaultDuties(rolePermissions: any, managerLevel: boolean): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const d of USER_DUTIES) {
    if (d.flag === 'isManager') out[d.flag] = managerLevel;
    else if (d.flag === 'isPigmyCollector') out[d.flag] = false; // chosen per person
    else out[d.flag] = dutyAllowed(d, rolePermissions);
  }
  return out;
}
