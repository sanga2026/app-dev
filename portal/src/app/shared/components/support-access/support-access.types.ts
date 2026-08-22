export interface SupportAccessGrant {
  id: string;
  bankId: string;
  bank?: { id: string; name: string };
  branchId: string | null;
  branch?: { id: string; name: string } | null;
  reason: string;
  ticketId: string | null;
  ticketReference: string | null;
  resources: string[];
  scope: 'READ_ONLY' | 'READ_WRITE';
  status: 'PENDING' | 'APPROVED' | 'DENIED' | 'REVOKED' | 'EXPIRED';
  requestedDurationMinutes: number;
  expiresAt: string;
  createdAt: string;
  decidedAt: string | null;
  revokedAt: string | null;
  requestedBy?: { firstName: string; lastName: string; isSystem?: boolean };
  decidedBy?: { firstName: string; lastName: string; isSystem?: boolean } | null;
  revokedBy?: { firstName: string; lastName: string; isSystem?: boolean } | null;
}

export type SupportAccessStatusLabel = 'PENDING' | 'ACTIVE' | 'DENIED' | 'EXPIRED' | 'REVOKED';

export function isGrantActive(g: SupportAccessGrant): boolean {
  return g.status === 'APPROVED' && new Date(g.expiresAt).getTime() > Date.now();
}

export function isGrantPending(g: SupportAccessGrant): boolean {
  return g.status === 'PENDING' && new Date(g.expiresAt).getTime() > Date.now();
}

export function grantStatusLabel(g: SupportAccessGrant): SupportAccessStatusLabel {
  if (g.status === 'REVOKED') return 'REVOKED';
  if (g.status === 'DENIED') return 'DENIED';
  if (isGrantPending(g)) return 'PENDING';
  if (isGrantActive(g)) return 'ACTIVE';
  return 'EXPIRED';
}

export function grantActorName(actor?: { firstName: string; lastName: string; isSystem?: boolean } | null): string {
  if (!actor) return '—';
  if (actor.isSystem) return 'System';
  return `${actor.firstName} ${actor.lastName}`;
}

export const RESTRICTED_RESOURCES = [
  'customers', 'accounting', 'loans', 'reports', 'bank-products', 'loan-approval-limits',
  'branches', 'number-ranges', 'users', 'roles', 'account-products',
];
