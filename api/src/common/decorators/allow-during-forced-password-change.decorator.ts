import { SetMetadata } from '@nestjs/common';

export const ALLOW_DURING_FORCED_PASSWORD_CHANGE_KEY =
  'allow_during_forced_password_change';

/**
 * Marks a route as reachable even while the caller's UserEntity.mustChangePassword
 * is true — normally PermissionsGuard blocks every route for such a user (see
 * its own check) until they've set their own password, since an
 * admin-issued/initial password must never keep working indefinitely. Apply
 * this ONLY to the self-service password-change endpoint itself
 * (`PUT /users/:id/password`); nothing else should need it.
 */
export const AllowDuringForcedPasswordChange = () =>
  SetMetadata(ALLOW_DURING_FORCED_PASSWORD_CHANGE_KEY, true);
