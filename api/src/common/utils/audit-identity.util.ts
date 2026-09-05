import { UserEntity } from '../../modules/users/entities/user.entity';
import { TenantScope } from './tenant-scope.util';

// Safe, deliberately narrow projection of a creator/updater relation for
// embedding in an API response — never the raw UserEntity (which carries
// email/phone/bankId/isLocked/preferences/etc, and for banks/branches even
// the actor's full permissions matrix via role). id/firstName/lastName are
// nulled out (not just omitted client-side) when isSystem is true, so the
// Platform Owner's identity never actually leaves the server for a masked view.
export interface AuditActor {
  id: string | null;
  firstName: string | null;
  lastName: string | null;
  isSystem: boolean;
  // Included only so the frontend can build a link to the actor's own
  // profile — not meaningfully more sensitive than `id` (already exposed
  // here), and nulled out the same way whenever isSystem masks the rest of
  // the identity. Whether a click-through actually resolves is still gated
  // by the viewer's own permissions on that route, same as everywhere else.
  bankId: string | null;
  branchId: string | null;
}

/**
 * Platform-level (Platform Owner) authorship should read as "System" to any
 * non-platform viewer — bank/branch staff should never see which individual
 * Platform Owner touched a record, only that the platform did. Support is
 * deliberately NOT masked: it's a bankId/branchId-null role too, but its
 * actions are user-facing (tickets/chat), not back-office platform actions,
 * so isPlatformRole() (Platform Owner only) is used for the actor check rather
 * than isPlatformUser() (which would also catch Support) — the same
 * distinction isBankWideLoanApprover() already relies on for the same reason.
 * The viewer check uses isPlatformUser() so Support, as a platform-scoped
 * viewer, can still see real Platform Owner names (platform staff see each
 * other), matching how every other platform/bank/branch split in this app
 * treats "platform" as an ID-presence question, not a role-slug one.
 */
export class AuditIdentity {
  static resolve(
    actor: UserEntity | null | undefined,
    viewer: UserEntity | null | undefined,
  ): AuditActor {
    if (!actor) {
      return { id: null, firstName: null, lastName: null, isSystem: false, bankId: null, branchId: null };
    }

    const actorIsPlatformOwner = TenantScope.isPlatformRole(actor.roleType);
    const viewerIsPlatform = !!viewer && TenantScope.isPlatformUser(viewer);

    if (actorIsPlatformOwner && !viewerIsPlatform) {
      return { id: null, firstName: null, lastName: null, isSystem: true, bankId: null, branchId: null };
    }

    return {
      id: actor.id,
      firstName: actor.firstName,
      lastName: actor.lastName,
      isSystem: false,
      bankId: actor.bankId,
      branchId: actor.branchId,
    };
  }
}
