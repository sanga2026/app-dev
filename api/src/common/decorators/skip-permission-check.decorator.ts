import { SetMetadata } from '@nestjs/common';

export const SKIP_PERMISSION_CHECK_KEY = 'skip_permission_check';

/**
 * Marks a route as exempt from PermissionsGuard's resource/action check
 * entirely — for genuinely self-service-only endpoints (change my own
 * password, edit my own profile) that every authenticated user must reach
 * regardless of what their role's permission matrix says, and which do their
 * own explicit "is this actually me?" check in the handler instead.
 *
 * Without this, PermissionsGuard falls back to extracting a resource from the
 * URL (e.g. 'users' for /users/:id/anything) and the HTTP-method-based action
 * — which silently 403s these routes for any role without that resource's
 * CRUD permission, even though the route was never meant to be gated by it.
 */
export const SkipPermissionCheck = () =>
  SetMetadata(SKIP_PERMISSION_CHECK_KEY, true);
