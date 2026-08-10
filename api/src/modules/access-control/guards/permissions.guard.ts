import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { REQUIRE_PERMISSIONS_KEY } from '../../../common/decorators/require-permissions.decorator';
import { SKIP_PERMISSION_CHECK_KEY } from '../../../common/decorators/skip-permission-check.decorator';
import { PermissionAction } from '../entities/role.entity';
import { SystemLoggingService } from '../../system-logs/system-logging.service';

@Injectable()
export class PermissionsGuard implements CanActivate {
  private readonly logger = new Logger(PermissionsGuard.name);

  constructor(
    private reflector: Reflector,
    private readonly systemLogging: SystemLoggingService,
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
      throw new UnauthorizedException(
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
      throw new ForbiddenException(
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
      throw new ForbiddenException(
        `This feature has been disabled for your institution by the platform.`,
      );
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
      throw new ForbiddenException(
        `Access Violation: Your role does not grant access to the '${resource}' module.`,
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
        throw new ForbiddenException(
          `Operation Blocked: Your role cannot perform '${requiredAction}' on ${resource}.`,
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
      throw new ForbiddenException(this.buildDenialMessage(action, resource));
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
    const pathSegments = request.url.split('?')[0].split('/').filter(Boolean);
    if (pathSegments[0] === 'api' && pathSegments[1] === 'v1') {
      return pathSegments[2];
    } else if (pathSegments[0] === 'v1' || pathSegments[0] === 'api') {
      return pathSegments[1];
    }
    return pathSegments[0];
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
  ): string {
    const messages: Record<string, string> = {
      read: `Access Violation: You do not have permission to view ${resource}.`,
      create: `Operation Blocked: Your role cannot create new ${resource}.`,
      update: `Update Denied: Insufficient privileges to modify ${resource}.`,
      delete: `Critical Violation: Your role is not authorized to delete ${resource}.`,
      approve: `Approval Blocked: Your role cannot approve ${resource}.`,
      disburse: `Disbursement Blocked: Your role cannot disburse ${resource}.`,
      reject: `Rejection Blocked: Your role cannot reject ${resource}.`,
      changepassword: `Password Reset Blocked: Your role cannot change passwords for ${resource}.`,
      export: `Export Blocked: Your role cannot export ${resource}.`,
    };
    return (
      messages[action] ?? `Permission denied for '${action}' on ${resource}.`
    );
  }
}
