import { isPlatformRoleType } from '../../common/utils/role-hierarchy.util';
import {
  Controller,
  Post,
  Body,
  Patch,
  Param,
  Get,
  Query,
  ParseBoolPipe,
  Logger,
  HttpStatus,
  HttpCode,
  UseGuards,
  Put,
  Req,
  ParseUUIDPipe,
  Delete,
  DefaultValuePipe,
  ParseIntPipe,
} from '@nestjs/common';
import { UsersService } from './users.service';
import {
  CodedBadRequestException,
  CodedForbiddenException,
} from '../../common/utils/coded-exception.util';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from './entities/user.entity';
import { UserRole } from '../access-control/enums/user-role.enum';
import { ApiOperation } from '@nestjs/swagger';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UpdateOwnProfileDto } from './dto/update-own-profile.dto';
import { SkipPermissionCheck } from '../../common/decorators/skip-permission-check.decorator';
import { AllowDuringForcedPasswordChange } from '../../common/decorators/allow-during-forced-password-change.decorator';
import { UpdatePasswordDto } from './dto/update-password.dto';
import { CreateUserDto } from './dto/create-user.dto';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { SystemLoggingService } from '../system-logs/system-logging.service';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { SaveCustomValuesDto } from '../custom-fields/dto/save-custom-values.dto';

@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('users')
export class UsersController {
  private readonly logger = new Logger(UsersController.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly systemLogging: SystemLoggingService,
  ) {}

  // ==========================================================================
  // SECTION 2: TENANT ONBOARDING (Bank & Branch Level)
  // These routes are used by Sagar/Nisarga for institution-level management
  // ==========================================================================

  /**
   * ONBOARD BANK USER (HDFC/SBI Style)
   * Path: POST /users/onboard
   * logic: Platform Owner creates Bank Admins. Bank Admins create Branch Staff.
   */
  @Post('onboard')
  @RequirePermissions('users', 'create')
  @HttpCode(HttpStatus.CREATED)
  async createUser(
    @Body() dto: CreateUserDto,
    @CurrentUser() admin: UserEntity,
  ) {
    // 🛡️ 1. TENANT ENFORCEMENT: any bank-scoped caller (Bank Admin OR a
    // bank-custom role with 'users:create') can ONLY onboard users for their
    // own bank — was previously gated on the literal 'BANK_ADMIN' slug, which
    // would have let a bank-custom role with this permission pass an
    // arbitrary bankId in the request body (masked in practice only because
    // UsersService.createUser() independently re-derives the correct scope
    // via TenantScope.resolveBankScope() before persisting — this keeps that
    // guarantee explicit at the boundary instead of relying on the service's
    // redundant check alone).
    if (!TenantScope.isPlatformUser(admin)) {
      dto.bankId = admin.bankId; // Force the bankId to match the admin's bank context
    }

    // 🛡️ 2. PRIVILEGE ESCALATION GUARD:
    // Prevent non-PlatformOwners from onboarding other high-level admins or
    // Support staff — both are bankId-null platform identities. Defense in
    // depth: UsersService.createUser() re-checks this against the resolved
    // RoleEntity (not the raw, client-supplied dto.roleType) regardless.
    if (
      admin.role?.role !== UserRole.PLATFORM_OWNER &&
      isPlatformRoleType(dto.roleType)
    ) {
      // This is the guard that actually fires for the common case (a literal
      // roleType match) — UsersService.createUser()'s identical-looking
      // check only ever reaches its own log call for the edge cases this
      // one misses (e.g. case variation), so it's logged here too. 403s
      // aren't in the global exception filter's NOTEWORTHY_4XX set.
      this.systemLogging
        .logError({
          severity: 'WARNING',
          category: 'BUSINESS_LOGIC',
          message: `Privilege escalation attempt: non-Platform-Owner tried to onboard a ${dto.roleType} account.`,
          operation: 'UsersController.createUser',
          bankId: admin.bankId ?? null,
          userId: admin.id,
          statusCode: 403,
          context: { attemptedRoleType: dto.roleType },
        })
        .catch(() => {});
      throw new CodedForbiddenException(
        'USERS.ESCALATION_DENIED_ONBOARD',
        'Escalation Denied: Insufficient authority to create a Platform Owner or Support account.',
      );
    }

    // 🛡️ 3. DATA INTEGRITY: Ensure bankId exists for institutional users —
    // Platform Owner and Support are the only two roles genuinely allowed to
    // have no bank at all (both are platform-scoped identities).
    if (
      !dto.bankId &&
      admin.role?.role === UserRole.PLATFORM_OWNER &&
      !isPlatformRoleType(dto.roleType)
    ) {
      throw new CodedBadRequestException(
        'USERS.BANK_ID_MANDATORY',
        'A bankId is mandatory for institutional users.',
      );
    }

    this.logger.log(
      `[ONBOARDING] ${admin.email} is registering a new ${dto.roleType} for Bank: ${dto.bankId}`,
    );

    return await this.usersService.createUser(dto, admin);
  }

  /**
   * ASSIGN ROLE
   * Path: PATCH /users/:id/assign-role
   * Use Case: Changing a Staff member to a Branch Manager.
   */
  /**
   * ASSIGN ROLE
   * Path: PATCH /users/:id/assign-role
   * * @param id - The UUID or StaffID of the target user.
   * @Body('roleIdentifier') - Can be a UUID (GUID) or a readable Slug ('BRANCH_MANAGER').
   */
  @Patch(':id/assign-role')
  @RequirePermissions('users', 'update')
  @HttpCode(HttpStatus.OK)
  async assignRole(
    @Param('id') userId: string,
    @Body('roleIdentifier') roleIdentifier: string, // 👈 Changed from roleId to Identifier
    @CurrentUser() admin: UserEntity,
  ) {
    // 1. Basic Validation
    if (!roleIdentifier) {
      throw new CodedBadRequestException(
        'USERS.ROLE_IDENTIFIER_REQUIRED',
        'roleIdentifier (UUID or Slug) is required in the request body.',
      );
    }

    this.logger.log(
      `[ROLE_ASSIGNMENT_INIT]: ${admin.email} is updating role for User: ${userId} to: ${roleIdentifier}`,
    );

    // 2. Delegate to the Hybrid Service method
    return await this.usersService.assignRoleToUser(
      userId,
      roleIdentifier,
      admin,
    );
  }

  // ==========================================================================
  // SECTION 3: DATA RETRIEVAL (Audit & Management)
  // ==========================================================================

  /**
   * LIST USERS
   * Filters: Role, Branch, and the HDFC-standard Staff ID.
   */
  @Get()
  @RequirePermissions('users', 'read')
  async findAll(
    @CurrentUser() requester: UserEntity,

    // 🚀 2. THE ALIGNMENT: Changed 'roleId' to 'role' to perfectly match your Service logic
    @Query('role') role?: string,
    @Query('branchId') branchId?: string,
    @Query('staffId') staffId?: string,
    // Note: If you want to use the isActive and search filters from your service, add them here too!
    @Query('isActive') isActive?: string,
    @Query('search') search?: string,
    @Query('bankId') bankId?: string,
    @Query('allBranches') allBranches?: string,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit?: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset?: number,
  ) {
    // The requester object will now 100% exist!
    return await this.usersService.findAll(requester, {
      role,
      branchId,
      staffId,
      isActive,
      search,
      bankId,
      allBranches,
      limit,
      offset,
    });
  }

  /**
   * FETCH USER DETAILS
   * Path: GET /users/:identifier (Accepts UUID or Staff ID)
   */
  @Get(':identifier')
  @RequirePermissions('users', 'read')
  @ApiOperation({ summary: 'Fetch user by UUID, Email, Username, or Staff ID' })
  async findOne(
    @Param('identifier') identifier: string,
    @CurrentUser() requester: UserEntity,
  ) {
    // 🛡️ Pre-validation: Ensure identifier isn't just whitespace
    if (!identifier || identifier.trim().length === 0) {
      throw new CodedBadRequestException(
        'USERS.INVALID_IDENTIFIER_LABEL',
        'A valid user identifier must be provided.',
      );
    }

    return await this.usersService.findOne(identifier.trim(), requester);
  }

  /**
   * SHOW HIERARCHY: "who reports to whom" for a user — self-view from the
   * Profile page, or admin view via Manage Users (same tenant-scoped findOne
   * guard as the regular detail fetch, since it's built on top of it).
   * Path: GET /users/:identifier/hierarchy
   */
  @Get(':identifier/hierarchy')
  // Everyone may see their own chart (Profile > Show Hierarchy); someone
  // else's needs 'users: read', checked below.
  @SkipPermissionCheck()
  @ApiOperation({
    summary: "Fetch a user's reporting chain and direct reports",
  })
  async getHierarchy(
    @Param('identifier') identifier: string,
    @CurrentUser() requester: UserEntity,
  ) {
    if (!identifier || identifier.trim().length === 0) {
      throw new CodedBadRequestException(
        'USERS.INVALID_IDENTIFIER_LABEL',
        'A valid user identifier must be provided.',
      );
    }
    const id = identifier.trim();
    const isSelf = id === requester.id || id === requester.username || id === requester.email;
    if (!isSelf && requester.role?.permissions?.users?.read !== true) {
      throw new CodedForbiddenException(
        'USERS.HIERARCHY_OWN_ONLY',
        'You can only see your own reporting line.',
      );
    }
    return await this.usersService.getHierarchy(id, requester);
  }

  // ==========================================================================
  // SECTION 4: SECURITY & STATUS (Operational)
  // ==========================================================================

  /**
   * UPDATE USER PROFILE (Admin editing another user, or their own via the
   * 'users' permission an admin role holds — NOT the self-service path for
   * roles with no 'users' access at all; see PATCH :id/profile for that).
   */
  @Patch(':id')
  @RequirePermissions('users', 'update')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateProfileDto, // 🚀 Changed from 'any' to UpdateProfileDto
    @CurrentUser() requester: UserEntity,
  ) {
    return await this.usersService.update(id, dto, requester);
  }

  @Patch(':id/custom-fields')
  @RequirePermissions('users', 'update')
  async updateCustomFields(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveCustomValuesDto,
    @CurrentUser() requester: UserEntity,
  ) {
    return await this.usersService.updateCustomFields(id, dto.values, requester);
  }

  @Get(':id/change-log')
  @RequirePermissions('users', 'read')
  async getChangeLog(
    @Param('id') id: string,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const { data, total } = await this.usersService.getChangeLog(id, { limit, offset, dateFrom, dateTo });
    return { success: true, data, total };
  }

  /**
   * UPDATE MY OWN PROFILE — self-service only, deliberately no
   * @RequirePermissions gate (mirrors PUT :id/password below): every
   * authenticated user, regardless of what their role's 'users' permission
   * says, must be able to save their own name/phone/preferences (theme,
   * language, notification toggles, ...). UpdateOwnProfileDto is the actual
   * safety boundary here — it excludes roleType/roleId/hierarchyLevel/
   * isLoanApprover/isKycApprover/isManager, so this can never be used to
   * self-escalate the way the admin PATCH :id route could if it were opened
   * up the same way.
   */
  @Patch(':id/profile')
  @SkipPermissionCheck()
  async updateOwnProfile(
    @Param('id') id: string,
    @Body() dto: UpdateOwnProfileDto,
    @CurrentUser() requester: UserEntity,
  ) {
    if (requester.id !== id) {
      throw new CodedForbiddenException('USERS.CAN_ONLY_UPDATE_OWN_PROFILE', 'You can only update your own profile.');
    }
    return await this.usersService.update(id, dto, requester);
  }

  @Delete(':id')
  @RequirePermissions('users', 'delete')
  async remove(
    @Param('id', ParseUUIDPipe) id: string, // Forces the ID to be a valid UUID before hitting the service
    @CurrentUser() requester: UserEntity, // Grabs the user making the request from the JWT token
  ) {
    return await this.usersService.remove(id, requester);
  }

  @Put(':id/password')
  @SkipPermissionCheck()
  @AllowDuringForcedPasswordChange()
  async updatePassword(
    @Param('id') id: string,
    @Body() updatePasswordDto: UpdatePasswordDto,
    @CurrentUser() requester: UserEntity,
    @Req() req: any, // 🚀 Access the raw request
  ) {
    // 🛡️ SELF-SERVICE ONLY: this endpoint has no @RequirePermissions gate by
    // design (any authenticated user must be able to change their own
    // password regardless of role), so it must never act on a different
    // account — the current-password check alone is not an authorization check.
    if (requester.id !== id) {
      throw new CodedForbiddenException('USERS.CAN_ONLY_CHANGE_OWN_PASSWORD', 'You can only change your own password.');
    }

    // Extracting IP (handling proxy headers) and User-Agent
    const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
    const ua = req.headers['user-agent'];

    return this.usersService.updatePassword(id, updatePasswordDto, ip, ua);
  }
  /**
   * ADMIN PASSWORD RESET
   * Path: PATCH /users/:id/reset-password
   * Issues a new temporary password for a user who can't reset their own
   * (lost/forgotten, or locked out — see AuthService.login()'s lockout
   * counter). Also doubles as the unlock action for a locked account.
   */
  @Patch(':id/reset-password')
  @RequirePermissions('users', 'changepassword')
  async resetPasswordForUser(
    @Param('id') id: string,
    @CurrentUser() requester: UserEntity,
    @Req() req: any,
  ) {
    const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
    const ua = req.headers['user-agent'];
    return this.usersService.resetPasswordForUser(id, requester, ip, ua);
  }

  /**
   * TOGGLE ACCOUNT STATUS
   * Path: PATCH /users/:id/status
   * Security: Used for immediate suspension of compromised or resigned staff.
   */
  @Patch(':id/status')
  @RequirePermissions('users', 'update')
  async toggleStatus(
    @Param('id') id: string,
    @Body('isActive', ParseBoolPipe) isActive: boolean,
    @CurrentUser() requester: UserEntity,
  ) {
    this.logger.warn(
      `[SECURITY] User ${id} status toggled to ${isActive} by ${requester.email}`,
    );
    return await this.usersService.toggleStatus(id, isActive, requester);
  }
}
