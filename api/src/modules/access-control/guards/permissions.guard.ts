import { CanActivate, ExecutionContext, Injectable, Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { REQUIRE_PERMISSIONS_KEY } from '../../../common/decorators/require-permissions.decorator';
import { SKIP_PERMISSION_CHECK_KEY } from '../../../common/decorators/skip-permission-check.decorator';
import { PLATFORM_MONEY_KEY } from '../../../common/decorators/platform-money.decorator';
import { PermissionAction } from '../entities/role.entity';
import { SystemLoggingService } from '../../system-logs/system-logging.service';
import {
  GUARD_BLOCKED_RESOURCES,
  resolveResourceFromPath,
} from '../../../common/constants/platform-restricted-resources.const';
import { DataSource } from 'typeorm';
import {
  SUPPORT_VIEW_ALLOWED_WRITES,
  SupportViewContext,
} from '../../support-access/support-view.util';
import { recordSupportView } from '../../support-access/support-view-log';
import {
  CodedUnauthorizedException,
  CodedForbiddenException,
} from '../../../common/utils/coded-exception.util';

@Injectable()
export class PermissionsGuard implements CanActivate {
  private readonly logger = new Logger(PermissionsGuard.name);

  constructor(
    private reflector: Reflector,
    private readonly systemLogging: SystemLoggingService,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Fire-and-forget System Log capture for authorization denials — this
   * guard is the single enforcement choke point for nearly every
   * permission-gated request across the whole app, yet a 403 is explicitly
   * NOT one of the global SystemLogExceptionFilter's NOTEWORTHY_4XX codes
   * (see its own doc comment), so without this, every denial here vanished
   * after the Nest logger line scrolled off stdout. Never awaited — must not
   * add latency to the hottest guard in the request pipeline.
   */
  private logSecurityEvent(
    request: any,
    user: any,
    message: string,
    operation: string,
    context?: Record<string, unknown>,
  ): void {
    // A refusal in support view also goes on the bank's list of what the
    // platform user tried to open.
    if (user?.supportView) {
      recordSupportView(this.dataSource, user.supportView, {
        kind: 'DENIED',
        method: String(request.method).toUpperCase(),
        path: String(request.originalUrl ?? request.url ?? ''),
        statusCode: 403,
        ipAddress: request.ip ?? null,
      });
    }
    this.systemLogging
      .logError({
        severity: 'WARNING',
        category: 'BUSINESS_LOGIC',
        message,
        operation,
        bankId: user?.bankId ?? null,
        branchId: user?.branchId ?? null,
        userId: user?.id ?? null,
        httpMethod: request.method,
        path: request.originalUrl ?? request.path,
        statusCode: 403,
        context,
      })
      .catch(() => {});
  }

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user) {
      throw new CodedUnauthorizedException(
        'AUTH.REQUIRED_FOR_PERMISSIONS',
        'Authentication required to verify permissions.',
      );
    }

    // mustChangePassword enforcement lives in JwtAuthGuard (runs before this
    // guard on every route that has one) — see its own doc comment for why:
    // some controllers apply JwtAuthGuard alone and never reach this guard.

    // Explicitly self-service-only routes (change my own password, edit my
    // own profile) do their own "is this actually me?" check in the handler —
    // skip the resource/action check entirely rather than let the URL-based
    // fallback below silently 403 them for roles with no 'users' permission.
    const skipCheck = this.reflector.getAllAndOverride<boolean>(
      SKIP_PERMISSION_CHECK_KEY,
      [context.getHandler(), context.getClass()],
    );

    // 🛡️ Support view — a platform user inside one bank's own screens under
    // a request that bank approved (JwtStrategy built this user from the
    // grant). Nothing may change unless the bank approved "view and change"
    // for that exact area; a few self-service calls (sign out, leave
    // support view) are the only other writes. Self-service writes that
    // skip the matrix (profile, preferences, password) are refused too —
    // they would act on the platform user's own record from inside a bank.
    if (user.supportView) {
      const view = user.supportView as SupportViewContext;
      const method = String(request.method).toUpperCase();
      const path = String(request.originalUrl ?? request.url ?? '').split('?')[0];
      const isWrite = !['GET', 'HEAD', 'OPTIONS'].includes(method);
      if (isWrite && !SUPPORT_VIEW_ALLOWED_WRITES.some((re) => re.test(path))) {
        const meta = this.reflector.getAllAndOverride<{ resource: string; action: PermissionAction } | null>(
          REQUIRE_PERMISSIONS_KEY,
          [context.getHandler(), context.getClass()],
        );
        const action = meta?.action;
        const readLike = action === 'read' || action === 'export';
        const target = meta?.resource ?? this.extractResourceFromUrl(request);
        const changeApproved =
          !skipCheck && view.scope === 'READ_WRITE' && view.resources.includes(target);
        if (!readLike && !changeApproved) {
          this.logSecurityEvent(
            request,
            user,
            `${user.email} tried to change '${target}' in support view of bank ${view.bankId} — the request was approved for viewing only.`,
            'PermissionsGuard.supportView',
            { grantId: view.grantId, target, method },
          );
          throw new CodedForbiddenException(
            'SUPPORT_ACCESS.VIEW_READ_ONLY',
            'You are viewing this bank under a support request. The bank approved viewing only, so nothing can be changed.',
          );
        }
      }
      request.supportGrant = { id: view.grantId, scope: view.scope, resources: view.resources, bankId: view.bankId };
    }
    // 🛡️ Money routes (bills, payments, refunds, revenue). A platform user
    // also needs `platform-billing` for these, so Platform Support can work
    // with a bank without seeing what it pays. Bank and branch users are
    // left to their own permissions below.
    const moneyAction = this.reflector.getAllAndOverride<'read' | 'update' | undefined>(
      PLATFORM_MONEY_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (moneyAction && !user.supportView && !user.bankId && !user.branchId) {
      const billing = user.role?.permissions?.['platform-billing'] ?? {};
      if (billing[moneyAction] !== true) {
        this.logSecurityEvent(
          request,
          user,
          `${user.email} was refused a billing screen: their platform role has no billing access.`,
          'PermissionsGuard.platformMoney',
          { action: moneyAction, path: request.originalUrl ?? request.url },
        );
        throw new CodedForbiddenException(
          'PERMISSIONS.PLATFORM_BILLING_ONLY',
          'Bills, payments and revenue are only open to the platform billing team.',
        );
      }
      // Billing access alone decides money routes for platform staff, so a
      // billing clerk can record a payment without the right to edit banks.
      this.stashMeteringContext(request, 'platform-billing', moneyAction);
      return true;
    }
    if (skipCheck) {
      // Still a real feature usage (e.g. "change my own password") even
      // though it bypasses the permission check itself — stash a best-effort
      // resource/action so UsageMeterInterceptor can still count it.
      this.stashMeteringContext(
        request,
        this.extractResourceFromUrl(request),
        this.mapMethodToAction(request.method),
      );
      return true;
    }

    const roleSlug = user.roleType || user.role?.role;

    if (!user.role || !user.role.permissions) {
      this.logger.warn(
        `Permission Denied: User ${user.email} lacks a populated permissions object.`,
      );
      this.logSecurityEvent(
        request,
        user,
        `${user.email} was denied access: no populated permissions object on their role.`,
        'PermissionsGuard.canActivate',
      );
      throw new CodedForbiddenException(
        'PERMISSIONS.MISSING_PERMISSIONS_OBJECT',
        'Access Denied: Your account profile is missing assigned permissions.',
      );
    }

    // Extract resource from decorator metadata (takes priority over URL extraction)
    const decoratorMeta = this.reflector.getAllAndOverride<{
      resource: string;
      action: PermissionAction;
    } | null>(REQUIRE_PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    let resource: string;
    const requiredAction: PermissionAction | null =
      decoratorMeta?.action ?? null;

    if (decoratorMeta?.resource) {
      resource = decoratorMeta.resource;
    } else {
      resource = this.extractResourceFromUrl(request);
    }

    // Platform-level feature exclusion — checked BEFORE the role's own
    // permission grant, since this is a stronger gate ("your institution
    // doesn't have this feature at all right now" vs. "your role doesn't
    // grant you this"). `excludedFeatures` is stashed onto req.user by
    // JwtStrategy on every request (see its doc comment) — always an
    // array, empty for platform users and banks with no exclusions, so
    // this check is a no-op for them. See CONTROLLABLE_FEATURES for the
    // fixed, curated catalog of which resources can ever appear here.
    if (user.excludedFeatures?.includes(resource)) {
      throw new CodedForbiddenException(
        'PERMISSIONS.FEATURE_DISABLED',
        'This feature has been disabled for your institution by the platform.',
      );
    }

    // 🛡️ Hard boundary, independent of the role-template matrix below: the
    // platform tier (no bankId AND no branchId) can never reach these
    // resources on a standing grant, no matter what its role's permissions
    // object says — see PLATFORM_RESTRICTED_RESOURCES' own doc comment for
    // why this can't just live in the seed matrix (a Platform Owner holding
    // roles:grantAny could otherwise just edit its own role template back
    // open). The ONLY way through is an active SupportAccessGrant — attached
    // to `user.activeSupportGrants` by JwtStrategy on every request, the
    // same way `excludedFeatures` is attached above, so revoking/expiring a
    // grant takes effect on the caller's very next request, not just their
    // next login — explicitly covering this resource, which then becomes
    // the authority for this request instead of the role's own (always
    // NO_ACCESS here) matrix entry. Bank-targeting for the grant itself is
    // enforced downstream by TenantScope.resolveGrantedBankScope(), which
    // reads the same `activeSupportGrants` array.
    const isPlatformScoped = !user.bankId && !user.branchId;
    if (isPlatformScoped && GUARD_BLOCKED_RESOURCES.has(resource)) {
      const activeGrants = (user.activeSupportGrants ?? []) as Array<{
        id: string;
        resources: string[];
        scope: string;
      }>;
      const grant = activeGrants.find((g) => g.resources?.includes(resource));
      const grantCoversResource = !!grant;
      if (!grantCoversResource) {
        this.logSecurityEvent(
          request,
          user,
          `${user.email} (platform-scoped) was blocked from restricted resource '${resource}' — no active support-access grant covers it.`,
          'PermissionsGuard.platformRestriction',
          { resource },
        );
        throw new CodedForbiddenException(
          'PERMISSIONS.REQUIRES_SUPPORT_ACCESS_GRANT',
          'Access Denied: Tenant operational data requires an approved support-access grant.',
        );
      }
      const effectiveAction: PermissionAction | null =
        requiredAction ?? this.mapMethodToAction(request.method);
      const isWrite = !!effectiveAction && effectiveAction !== 'read';
      if (isWrite && grant.scope !== 'READ_WRITE') {
        this.logSecurityEvent(
          request,
          user,
          `${user.email} attempted '${effectiveAction}' on '${resource}' under a READ_ONLY support-access grant.`,
          'PermissionsGuard.platformRestriction',
          { resource, effectiveAction, grantId: grant.id },
        );
        throw new CodedForbiddenException(
          'PERMISSIONS.SUPPORT_GRANT_READ_ONLY',
          'Access Denied: Your support-access grant for this bank is read-only.',
        );
      }
      // Stashed for AuditInterceptor's grant-aware branch (audits every
      // method, including reads, for the lifetime of this request) and for
      // TenantScope.resolveGrantedBankScope() downstream in the service
      // layer, which cross-checks the requested bankId against this exact
      // grant's own bankId.
      request.supportGrant = grant;
      this.logger.verbose(
        `Permission Granted via SupportAccessGrant ${grant.id}: ${user.email} -> ${effectiveAction ?? request.method} /${resource}`,
      );
      this.stashMeteringContext(request, resource, effectiveAction);
      return true;
    }

    const resourcePerms = user.role.permissions[resource];

    if (!resourcePerms) {
      this.logger.warn(
        `[SECURITY] ${user.email} attempted to access restricted resource: ${resource}`,
      );
      this.logSecurityEvent(
        request,
        user,
        `${user.email} attempted to access restricted resource '${resource}' — role grants no permissions on it at all.`,
        'PermissionsGuard.canActivate',
        { resource, requiredAction },
      );
      throw new CodedForbiddenException(
        'PERMISSIONS.NO_MODULE_ACCESS',
        `Access Violation: Your role does not grant access to the '${resource}' module.`,
        { resource },
      );
    }

    // If decorator specifies a custom action (e.g. approve, disburse), check it directly
    if (requiredAction) {
      const directGrant = resourcePerms[requiredAction] === true;
      const fallbackGrant =
        requiredAction === 'changepassword' && resourcePerms.update === true;

      if (!directGrant && !fallbackGrant) {
        this.logSecurityEvent(
          request,
          user,
          `${user.email} was denied '${requiredAction}' on '${resource}'.`,
          'PermissionsGuard.canActivate',
          { resource, requiredAction },
        );
        throw new CodedForbiddenException(
          'PERMISSIONS.ACTION_NOT_PERMITTED',
          `Operation Blocked: Your role cannot perform '${requiredAction}' on ${resource}.`,
          { action: requiredAction, resource },
        );
      }
      this.logger.verbose(
        `Permission Granted: ${user.email} (${roleSlug}) -> ${requiredAction} /${resource}`,
      );
      this.stashMeteringContext(request, resource, requiredAction);
      return true;
    }

    // Default HTTP method → action mapping
    const method = request.method;
    const action = this.mapMethodToAction(method);

    if (action && resourcePerms[action] === false) {
      this.logSecurityEvent(
        request,
        user,
        `${user.email} was denied '${action}' on '${resource}' (HTTP ${method}).`,
        'PermissionsGuard.canActivate',
        { resource, action, method },
      );
      const [code, fallback] = this.buildDenialMessage(action, resource);
      throw new CodedForbiddenException(code, fallback, { resource, action });
    }

    this.logger.verbose(
      `Permission Granted: ${user.email} (${roleSlug}) -> ${method} /${resource}`,
    );
    this.stashMeteringContext(request, resource, action);
    return true;
  }

  /**
   * URL-based resource extraction, used both as PermissionsGuard's own
   * fallback (when a route has no @RequirePermissions decorator) and by
   * UsageMeterInterceptor's SKIP_PERMISSION_CHECK branch above — kept as
   * one method so the two never resolve a path to a different resource.
   */
  private extractResourceFromUrl(request: any): string {
    return resolveResourceFromPath(request.url);
  }

  /**
   * Every successful authorization decision stashes the resource/action it
   * actually resolved onto the request object — UsageMeterInterceptor (which
   * runs AFTER this guard in Nest's request lifecycle) reads this directly
   * rather than re-deriving it, so billing metering can never disagree with
   * what the permission matrix itself just checked. Never set on a request
   * this guard rejects (throws before reaching here) — a 403 is never billed.
   */
  private stashMeteringContext(
    request: any,
    resource: string,
    action: PermissionAction | null,
  ): void {
    request.meteredResource = resource;
    request.meteredAction = action;
  }

  private mapMethodToAction(method: string): PermissionAction | null {
    switch (method) {
      case 'GET':
        return 'read';
      case 'POST':
        return 'create';
      case 'PATCH':
      case 'PUT':
        return 'update';
      case 'DELETE':
        return 'delete';
      default:
        return null;
    }
  }

  private buildDenialMessage(
    action: PermissionAction,
    resource: string,
  ): [string, string] {
    const messages: Record<string, [string, string]> = {
      read: ['PERMISSIONS.VIEW_DENIED', `Access Violation: You do not have permission to view ${resource}.`],
      create: ['PERMISSIONS.CREATE_DENIED', `Operation Blocked: Your role cannot create new ${resource}.`],
      update: ['PERMISSIONS.UPDATE_DENIED', `Update Denied: Insufficient privileges to modify ${resource}.`],
      delete: ['PERMISSIONS.DELETE_DENIED', `Critical Violation: Your role is not authorized to delete ${resource}.`],
      approve: ['PERMISSIONS.APPROVE_DENIED', `Approval Blocked: Your role cannot approve ${resource}.`],
      disburse: ['PERMISSIONS.DISBURSE_DENIED', `Disbursement Blocked: Your role cannot disburse ${resource}.`],
      reject: ['PERMISSIONS.REJECT_DENIED', `Rejection Blocked: Your role cannot reject ${resource}.`],
      changepassword: ['PERMISSIONS.CHANGE_PASSWORD_DENIED', `Password Reset Blocked: Your role cannot change passwords for ${resource}.`],
      export: ['PERMISSIONS.EXPORT_DENIED', `Export Blocked: Your role cannot export ${resource}.`],
    };
    return (
      messages[action] ?? ['PERMISSIONS.GENERIC_DENIED', `Permission denied for '${action}' on ${resource}.`]
    );
  }
}
