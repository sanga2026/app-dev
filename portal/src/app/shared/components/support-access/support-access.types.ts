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
  decisionNote?: string | null;
  enteredAt?: string | null;
  lastActivityAt?: string | null;
  viewCount?: number;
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
  'customers', 'accounting', 'loans', 'general-ledger', 'reports', 'bank-products', 'loan-approval-limits',
  'branches', 'number-ranges', 'users', 'roles', 'account-products', 'chat',
];

/** One row of what the platform user opened in support view. */
export interface SupportAccessViewItem {
  id: string;
  kind: 'ENTER' | 'VIEW' | 'CHANGE' | 'DENIED' | 'EXIT';
  method: string;
  path: string;
  resource: string;
  recordId: string | null;
  statusCode: number;
  ipAddress: string | null;
  createdAt: string;
}

export interface SupportAccessActivity {
  grant: SupportAccessGrant;
  summary: {
    views: number;
    changes: number;
    refused: number;
    entries: number;
    firstEnteredAt: string | null;
    lastActivityAt: string | null;
    byResource: { resource: string; kind: string; count: number }[];
  };
  items: SupportAccessViewItem[];
  total: number;
  limit: number;
  offset: number;
}

/** Translation key for an area name (falls back to the raw name). */
export function areaKey(resource: string): string {
  return 'SUPPORT_VIEW.AREA.' + (resource || '').toUpperCase().replace(/-/g, '_');
}

/** The approved length in words: 30 min, 1 h, 2 h … */
export function durationParts(minutes: number): { h: number; m: number } {
  return { h: Math.floor((minutes || 0) / 60), m: (minutes || 0) % 60 };
}
