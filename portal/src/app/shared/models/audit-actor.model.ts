// Mirrors the API's AuditActor shape (api/src/common/utils/audit-identity.util.ts)
// — every creator/updater field in any API response is already trimmed and
// viewer-aware server-side, so the frontend never needs its own masking
// logic, just a renderer for whatever shape this is.
export interface AuditActor {
  id: string | null;
  firstName: string | null;
  lastName: string | null;
  isSystem: boolean;
}
