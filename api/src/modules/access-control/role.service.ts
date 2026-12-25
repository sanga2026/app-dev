// src/modules/access-control/role.service.ts

import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, FindOptionsWhere } from 'typeorm';
import { RoleEntity } from './entities/role.entity';
import { UserEntity } from '../users/entities/user.entity';
import { UserReach } from '../../common/utils/user-reach.util';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { codedMessage } from '../../common/utils/coded-message.util';
import {
  CodedForbiddenException,
  CodedNotFoundException,
  CodedBadRequestException,
} from '../../common/utils/coded-exception.util';
import { CreateRoleDto } from './dto/create-role.dto';
import {
  sanitizeLocalizedNames,
  ROLE_LOCALIZABLE_NAME_FIELDS,
} from '../../common/utils/localized-names.util';
import { UpdateRoleDto } from './dto/update-role.dto';
import { RecordLockService } from '../record-locks/record-lock.service';
import { SystemLoggingService } from '../system-logs/system-logging.service';
import { EntityChangeLogService } from '../../common/services/entity-change-log.service';

// Global-template roles (bankId null) carrying the `hierarchy.platformIdentity`
// matrix flag are genuine platform identities, not org-chart roles a tenant
// operates — excluded from any role listing scoped to a specific bank; still
// visible on the platform-wide Roles admin screen (no bankId filter). Matrix-
// driven (any bank-custom role can never set this on itself anyway, since it's
// only meaningful for bankId-null global templates) rather than a hardcoded
// [PLATFORM_OWNER, SUPPORT] slug list.
const NOT_PLATFORM_IDENTITY_SQL = `(role.permissions->'hierarchy'->>'platformIdentity') IS DISTINCT FROM 'true'`;

@Injectable()
export class RolesService {
  private readonly logger = new Logger(RolesService.name);

  constructor(
    @InjectRepository(RoleEntity)
    private readonly roleRepo: Repository<RoleEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly recordLockService: RecordLockService,
    private readonly systemLogging: SystemLoggingService,
    private readonly changeLogService: EntityChangeLogService,
  ) {}

  /** Fire-and-forget System Log capture — mirrors the identical helper
   * already proven in BranchesService/BankProductService/etc. */
  private logSecurityEvent(params: {
    message: string;
    operation: string;
    requester: UserEntity;
    context?: Record<string, unknown>;
  }): void {
    this.systemLogging
      .logError({
        severity: 'WARNING',
        category: 'BUSINESS_LOGIC',
        message: params.message,
        operation: params.operation,
        bankId: params.requester.bankId ?? null,
        branchId: params.requester.branchId ?? null,
        userId: params.requester.id,
        statusCode: 403,
        context: params.context,
      })
      .catch(() => {});
  }

  /** TenantScope.assertBankAccess wrapped with System Log capture on the
   * BOLA path — mirrors BranchesService.assertBankAccessLogged(). */
  private assertBankAccessLogged(
    user: UserEntity,
    bankId: string | null,
    context: string,
    operation: string,
  ) {
    try {
      TenantScope.assertBankAccess(user, bankId, context);
    } catch (error) {
      this.logSecurityEvent({
        message: `Tenant bypass attempt: ${user.email} tried to act on a role belonging to another institution.`,
        operation,
        requester: user,
        context: { attemptedRoleBankId: bankId },
      });
      throw error;
    }
  }

  // 📝 1. CREATE ROLE
  async create(dto: CreateRoleDto, user: UserEntity) {
    const isPlatformOwner = TenantScope.isPlatformUser(user);
    this.assertHeadOffice(user, 'RolesService.create');

    // Privilege-escalation check — high-value to log: this is someone trying
    // to grant a permission they don't personally hold.
    if (dto.permissions) {
      await this.validatePrivilegeEscalation(
        user,
        dto.permissions,
        'RolesService.create',
      );
    }
    this.assertUniqueNavSequence(dto.permissions?.navigationOrder as any);

    const targetBankId = TenantScope.resolveBankScope(user, null);
    const sanitizedSlug = dto.slug.toUpperCase().trim();

    const existingRole = await this.roleRepo.findOne({
      where: {
        role: sanitizedSlug,
        bankId: targetBankId === null ? IsNull() : targetBankId,
      },
    });

    if (existingRole) {
      throw isPlatformOwner
        ? new CodedBadRequestException(
            'ROLES.GLOBAL_TEMPLATE_EXISTS',
            `A Global Template role with the identifier '${sanitizedSlug}' already exists.`,
            { slug: sanitizedSlug },
          )
        : new CodedBadRequestException(
            'ROLES.SLUG_ALREADY_EXISTS',
            `Your institution already has a role identified by '${sanitizedSlug}'. Please choose a unique identifier.`,
            { slug: sanitizedSlug },
          );
    }

    const role = this.roleRepo.create({
      ...dto,
      role: sanitizedSlug,
      bankId: targetBankId,
      localizedNames: sanitizeLocalizedNames(dto.localizedNames, ROLE_LOCALIZABLE_NAME_FIELDS),
      // A bankId-null role IS the platform-delivered-template definition —
      // findAll()'s "global template" branches now filter on isSystemRole
      // too, so this can never be left to the caller: a bankId-null,
      // isSystemRole:false row would silently vanish from every list (not
      // the platform page, not any bank's) yet still exist. Bank-scoped
      // creation (the normal case) is always isSystemRole:false, unchanged.
      isSystemRole: targetBankId === null,
      createdBy: user.id,
    });

    return await this.roleRepo.save(role);
  }

  // 📊 2. READ ALL (Context Aware) — paginated; a specific bank's Roles tab
  // passes `bankId` to see that bank's own roles + global templates, while
  // the platform-wide Roles page (Platform Owner, no bankId) sees only
  // platform-owned system templates — not every bank's roles too (see
  // assertPlatformResourceGrant()). A non-platform caller's bankId is
  // never trusted from the query string — always their own, to prevent
  // probing another bank's role list.
  async findAll(
    user: UserEntity,
    filters: {
      limit: number;
      offset: number;
      search?: string;
      bankId?: string;
      isActive?: boolean;
      /** STANDARD = delivered by the platform; CUSTOM = made by a bank. */
      type?: string;
    },
  ) {
    const { limit, offset, search, bankId, isActive, type } = filters;
    const isPlatformOwner = TenantScope.isPlatformUser(user);

    const query = this.roleRepo
      .createQueryBuilder('role')
      .leftJoinAndSelect('role.bank', 'bank');

    // A bankId-scoped query means "what can this bank assign to its own
    // users" — global templates are included, but platform-only identities
    // (Platform Owner, Support) never are, regardless of who's asking. A
    // SPECIFIC bank's custom roles are now walled off the same as
    // customers/loans/accounting — a Platform Owner browsing them needs an
    // active support-access grant. Omitting bankId entirely stays the
    // platform-native case (system role templates only) — it must NEVER
    // mean "every bank's roles too" (that was the previous unscoped-leak
    // behavior here).
    //
    // In every branch, a bankId-null row only ever counts as a "global
    // template" when isSystemRole is also true — create() enforces this same
    // invariant the other way (a bankId-null row can ONLY be created with
    // isSystemRole:true). Without this, a handful of legacy bankId-null
    // *custom* roles (created before that invariant existed) leaked into
    // every bank's role list and onto the platform-wide page alike, even
    // though neither one is a real platform-delivered template.
    if (isPlatformOwner) {
      if (bankId) {
        TenantScope.assertPlatformResourceGrant(user, bankId, 'roles');
        query.where(
          `(role.bankId = :bankId OR (role.bankId IS NULL AND role.isSystemRole = true AND ${NOT_PLATFORM_IDENTITY_SQL}))`,
          { bankId },
        );
      } else {
        query.where('role.bankId IS NULL AND role.isSystemRole = true');
      }
    } else {
      query.where(
        `(role.bankId = :bankId OR (role.bankId IS NULL AND role.isSystemRole = true AND ${NOT_PLATFORM_IDENTITY_SQL}))`,
        { bankId: user.bankId },
      );
    }

    if (search) {
      query.andWhere('(role.name ILIKE :s OR role.role ILIKE :s)', {
        s: `%${search}%`,
      });
    }

    if (isActive !== undefined) {
      query.andWhere('role.isActive = :isActive', { isActive });
    }

    if (type === 'STANDARD') query.andWhere('role.bankId IS NULL');
    else if (type === 'CUSTOM') query.andWhere('role.bankId IS NOT NULL');

    query
      .orderBy('role.isSystemRole', 'DESC')
      .addOrderBy('role.name', 'ASC')
      .take(limit)
      .skip(offset);

    const [data, total] = await query.getManyAndCount();

    // How many people hold each role (only this bank's people for a bank
    // caller — a standard role is shared by every bank) and how many
    // permissions it switches on, for the role cards.
    const ids = data.map((r) => r.id);
    const countBank = isPlatformOwner ? (bankId ?? null) : user.bankId;
    const counts: { roleId: string; n: number }[] = ids.length
      ? await this.userRepo.query(
          `SELECT "roleId", COUNT(*)::int AS n FROM users
            WHERE "roleId" = ANY($1) AND deleted_at IS NULL
              AND ($2::uuid IS NULL OR "bankId" = $2::uuid)
            GROUP BY "roleId"`,
          [ids, countBank],
        )
      : [];
    const byRole = new Map(counts.map((c) => [c.roleId, c.n]));
    const rows = data.map((r) => Object.assign(r, {
      usersCount: byRole.get(r.id) ?? 0,
      permissionCount: UserReach.granted(r.permissions).length,
    }));

    return {
      success: true,
      data: rows,
      meta: { total, limit, offset, hasMore: offset + data.length < total },
    };
  }

  /**
   * Copy a role (standard or custom) into a new custom role of the caller's
   * own bank — the way banks make their own version of a standard role.
   * Permissions the caller may not give are left out and listed back, so a
   * copy can never give more than its maker holds.
   */
  async copy(id: string, dto: { name?: string }, user: UserEntity) {
    const source = await this.roleRepo.findOne({ where: { id } });
    if (!source) throw new CodedNotFoundException('ROLES.NOT_FOUND', 'Role not found.');
    this.assertBankAccessLogged(user, source.bankId, 'a role belonging to another institution', 'RolesService.copy');
    const isPlatform = TenantScope.isPlatformUser(user);
    if (UserReach.isPlatformRole(source) && !isPlatform) {
      throw new CodedNotFoundException('ROLES.NOT_FOUND', 'Role not found.');
    }
    this.assertHeadOffice(user, 'RolesService.copy');
    const permissions: Record<string, any> = JSON.parse(JSON.stringify(source.permissions ?? {}));
    const leftOut: string[] = [];
    if (!this.canGrantAnyPermission(user)) {
      const mine: any = await this.grantableBy(user);
      for (const [res, acts] of Object.entries(permissions)) {
        if (res === 'navigation' || res === 'navigationOrder' || res === 'hierarchy') continue;
        if (!acts || typeof acts !== 'object') continue;
        for (const [act, on] of Object.entries(acts as Record<string, unknown>)) {
          if (on === true && mine?.[res]?.[act] !== true) { (acts as any)[act] = false; leftOut.push(`${res}.${act}`); }
        }
      }
    }
    const name = (dto.name?.trim() || `${source.name} (copy)`).slice(0, 100);
    const base = name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'ROLE';
    const targetBankId = isPlatform ? null : user.bankId;
    let slug = base;
    for (let n = 2; await this.roleRepo.findOne({ where: { role: slug, bankId: targetBankId === null ? IsNull() : targetBankId } }); n++) {
      slug = `${base}_${n}`.slice(0, 50);
    }
    const role = await this.roleRepo.save(this.roleRepo.create({
      role: slug,
      name,
      description: source.description,
      bankId: targetBankId,
      isSystemRole: targetBankId === null,
      isActive: true,
      permissions: permissions as any,
      createdBy: user.id,
    }));
    return {
      success: true,
      ...codedMessage('ROLES.COPIED', `Copied as '${name}'. Change its name and permissions, then give it to users.`, { role: name }),
      data: role,
      leftOut,
    };
  }

  // 🔍 2.5 READ ONE (Context Aware) - 🚀 NEW!
  async findOne(id: string, user: UserEntity) {
    const isPlatformOwner = TenantScope.isPlatformUser(user);

    const whereClause:
      | FindOptionsWhere<RoleEntity>
      | FindOptionsWhere<RoleEntity>[] = isPlatformOwner
      ? { id }
      : [
          { id, bankId: IsNull() } as FindOptionsWhere<RoleEntity>,
          { id, bankId: user.bankId } as FindOptionsWhere<RoleEntity>,
        ];

    const role = await this.roleRepo.findOne({
      where: whereClause,
      relations: ['creator', 'updater'],
    });

    if (!role) {
      throw new CodedNotFoundException('ROLES.NOT_FOUND_OR_ACCESS_DENIED', 'Role not found or access denied.');
    }

    // Dual-use gate — bankId-null system templates stay reachable for
    // platform-native management (no-ops below); a SPECIFIC bank's custom
    // role now needs an active support-access grant. See
    // assertPlatformResourceGrant()'s own doc comment.
    TenantScope.assertPlatformResourceGrant(user, role.bankId, 'roles');

    // People holding it (only this bank's people for a bank caller), so the
    // page can say why Delete is off.
    const [{ n }] = await this.userRepo.query(
      `SELECT COUNT(*)::int AS n FROM users WHERE "roleId" = $1 AND deleted_at IS NULL
         AND ($2::uuid IS NULL OR "bankId" = $2::uuid)`,
      [role.id, isPlatformOwner ? null : user.bankId],
    );
    return Object.assign(role, { usersCount: n as number, permissionCount: UserReach.granted(role.permissions).length });
  }

  // 📝 3. UPDATE ROLE (Clone-on-Write)
  async update(id: string, dto: UpdateRoleDto, user: UserEntity) {
    const role = await this.roleRepo.findOne({
      where: { id },
      relations: ['creator', 'updater'],
    });
    if (!role) throw new CodedNotFoundException('ROLES.NOT_FOUND', 'Role not found.');

    // 🛡️ EDIT-LOCK GUARD: someone else has this role open for editing right now.
    await this.recordLockService.checkLock('roles', id, user, role.name);

    const isPlatformOwner = TenantScope.isPlatformUser(user);

    // 🛡️ BOLA Guard
    this.assertBankAccessLogged(
      user,
      role.bankId,
      'a role belonging to another institution',
      'RolesService.update',
    );
    TenantScope.assertPlatformResourceGrant(user, role.bankId, 'roles');
    this.assertHeadOffice(user, 'RolesService.update');

    // 🛡️ System Role Guard
    if (role.isSystemRole && !this.canManageSystemRoles(user)) {
      this.logSecurityEvent({
        message: `${user.email} attempted to directly modify system role '${role.role}' without manageSystem authority.`,
        operation: 'RolesService.update',
        requester: user,
        context: { roleId: id, roleSlug: role.role },
      });
      throw new CodedForbiddenException(
        'ROLES.SYSTEM_ROLE_IMMUTABLE',
        'System roles cannot be directly modified. Please duplicate this role instead.',
      );
    }

    // Actively prevent privilege escalation during updates.
    if (dto.permissions) {
      await this.validatePrivilegeEscalation(user, dto.permissions, 'RolesService.update');
    }

    const finalSlug = dto.slug ? dto.slug.toUpperCase().trim() : role.role;
    const targetBankId = TenantScope.resolveBankScope(user, null);

    // 🚀 THE MAGIC: Bank Admin is editing a Global Template
    if (role.bankId === null && !isPlatformOwner) {
      const existingCustom = await this.roleRepo.findOne({
        where: {
          role: finalSlug,
          bankId: targetBankId === null ? IsNull() : targetBankId,
        },
      });

      if (existingCustom) {
        throw new CodedBadRequestException(
          'ROLES.CUSTOM_VERSION_ALREADY_EXISTS',
          `You already have a customized role identified by '${finalSlug}'. Please edit your custom version instead of the Global Template.`,
          { slug: finalSlug },
        );
      }

      this.logger.log(
        `[CLONE-ON-WRITE] Bank ${user.bankId} customizing Global Role ${role.role}`,
      );

      const mergedPermissions = this.mergePermissions(role.permissions, dto.permissions);
      this.assertUniqueNavSequence(mergedPermissions?.navigationOrder);

      const customRole = this.roleRepo.create({
        role: finalSlug,
        name: dto.name || role.name,
        description: dto.description || role.description,
        localizedNames:
          dto.localizedNames === undefined
            ? role.localizedNames
            : sanitizeLocalizedNames(dto.localizedNames, ROLE_LOCALIZABLE_NAME_FIELDS),
        bankId: user.bankId,
        isSystemRole: false,
        permissions: mergedPermissions,
        createdBy: user.id,
        updatedBy: user.id,
      });

      const savedCustomRole = await this.roleRepo.save(customRole);

      await this.userRepo.update(
        { bankId: user.bankId as string, roleId: role.id },
        { roleId: savedCustomRole.id },
      );

      // Releases the lock on the ORIGINAL template id (what the frontend
      // actually locked) — the clone gets its own id and was never locked.
      await this.recordLockService.release('roles', id, user);

      // Logged against the NEW row's id, not the original template's — the
      // clone is what actually changed (see this branch's own "THE MAGIC"
      // comment above). name/description only; the permissions matrix isn't
      // tracked field-by-field here (see EntityChangeLogService's own
      // diffing gotcha on object-shaped fields).
      await this.changeLogService.record({
        resource: 'role',
        entityId: savedCustomRole.id,
        before: { name: role.name, description: role.description },
        after: { name: savedCustomRole.name, description: savedCustomRole.description },
        trackedFields: ['name', 'description'],
        bankId: user.bankId ?? null,
        userId: user.id,
      });

      return savedCustomRole;
    }

    // 🛡️ RENAME COLLISION PREVENTION
    if (dto.slug && finalSlug !== role.role) {
      const collisionRole = await this.roleRepo.findOne({
        where: {
          role: finalSlug,
          bankId: targetBankId === null ? IsNull() : targetBankId,
        },
      });

      if (collisionRole && collisionRole.id !== id) {
        throw new CodedBadRequestException(
          'ROLES.RENAME_COLLISION',
          `Cannot rename. A role identified by '${finalSlug}' already exists in your institution.`,
          { slug: finalSlug },
        );
      }
      dto.slug = finalSlug;
    }

    // 🛡️ Deep-merge permissions per resource+action — a partial payload (e.g. just
    // { accounting: { create: true } }) must only touch what it names, never wipe
    // every other resource. A plain Object.assign here would replace role.permissions
    // wholesale with whatever the caller sent.
    const { permissions: incomingPermissions, ...restDto } = dto;
    // name/description only — the permissions matrix isn't tracked
    // field-by-field (see EntityChangeLogService's own diffing gotcha on
    // object-shaped fields; a whole-matrix "before/after" would just render
    // as an opaque, unreadable blob).
    const trackedFields = Object.keys(restDto).filter((f) => (restDto as any)[f] !== undefined);
    const beforeSnapshot: Record<string, unknown> = {};
    for (const field of trackedFields) beforeSnapshot[field] = (role as any)[field];

    Object.assign(role, restDto);
    if (restDto.localizedNames !== undefined) {
      role.localizedNames = sanitizeLocalizedNames(restDto.localizedNames, ROLE_LOCALIZABLE_NAME_FIELDS);
    }
    if (incomingPermissions) {
      role.permissions = this.mergePermissions(
        role.permissions,
        incomingPermissions,
      );
      this.assertUniqueNavSequence(role.permissions?.navigationOrder);
    }
    role.updatedBy = user.id;
    // The `updater` relation object loaded above still points at whoever
    // updated it before this call -- if left attached, TypeORM would derive
    // the updated_by FK from that stale object on save and silently discard
    // the scalar assignment just above (same class of bug fixed for
    // Banks/Branches -- see banks.service.ts/branches.service.ts).
    delete (role as any).updater;

    const saved = await this.roleRepo.save(role);
    saved.updater = user;
    await this.recordLockService.release('roles', id, user);

    if (trackedFields.length > 0) {
      await this.changeLogService.record({
        resource: 'role',
        entityId: id,
        before: beforeSnapshot,
        after: restDto,
        trackedFields,
        bankId: role.bankId,
        userId: user.id,
      });
    }

    return saved;
  }

  // 🛑 4. DELETE ROLE
  async remove(id: string, user: UserEntity) {
    const role = await this.roleRepo.findOne({ where: { id } });
    if (!role) throw new CodedNotFoundException('ROLES.NOT_FOUND', 'Role not found.');

    const isPlatformOwner = TenantScope.isPlatformUser(user);

    this.assertBankAccessLogged(
      user,
      role.bankId,
      'a role belonging to another institution',
      'RolesService.remove',
    );
    TenantScope.assertPlatformResourceGrant(user, role.bankId, 'roles');
    this.assertHeadOffice(user, 'RolesService.remove');

    if (role.isSystemRole && !this.canManageSystemRoles(user)) {
      this.logSecurityEvent({
        message: `${user.email} attempted to delete system role '${role.role}' without manageSystem authority.`,
        operation: 'RolesService.remove',
        requester: user,
        context: { roleId: id, roleSlug: role.role },
      });
      throw new CodedForbiddenException(
        'ROLES.GLOBAL_TEMPLATE_UNDELETABLE',
        'Global and System templates cannot be deleted.',
      );
    }
    if (role.bankId === null && !isPlatformOwner) {
      this.logSecurityEvent({
        message: `${user.email} attempted to delete a platform-level global template role '${role.role}'.`,
        operation: 'RolesService.remove',
        requester: user,
        context: { roleId: id, roleSlug: role.role },
      });
      throw new CodedForbiddenException(
        'ROLES.SYSTEM_TEMPLATE_UNDELETABLE',
        'Global and System templates cannot be deleted.',
      );
    }

    const activeUsers = await this.userRepo.count({ where: { roleId: id } });
    if (activeUsers > 0) {
      throw new CodedForbiddenException(
        'ROLES.IN_USE',
        `'${role.name}' is given to ${activeUsers} user(s). Give them another role first, then delete it.`,
        { count: activeUsers, role: role.name },
      );
    }

    await this.roleRepo.remove(role);
    return { success: true, ...codedMessage('ROLES.DELETED', 'Role deleted successfully.') };
  }

  /**
   * Merges an incoming (possibly partial) permissions payload into an existing
   * matrix one resource at a time, so a caller updating a single resource/action
   * never wipes out the rest of the role's permissions.
   */
  private mergePermissions(
    base: Record<string, any> | null | undefined,
    incoming: Record<string, any> | null | undefined,
  ) {
    const merged: Record<string, any> = { ...(base || {}) };
    for (const [resource, actions] of Object.entries(incoming || {})) {
      merged[resource] = {
        ...(merged[resource] || {}),
        ...(actions as object),
      };
    }
    return merged;
  }

  /**
   * Rejects a `permissions.navigationOrder` map (one sidebar sequence number
   * per NAVIGATION_RESOURCES key — see role.model.ts on the frontend) that
   * assigns the same number to two different items. The sidebar now sorts
   * purely by this one flat number across the ENTIRE menu, no per-section
   * partitioning (main-layout.component.ts's buildMenu()), so a duplicate
   * leaves the real order undefined. This is the authoritative half of the
   * check — the frontend's uniqueNavSequenceValidator() (permission-matrix
   * component) is only a live preview of this exact rule, not a separate
   * one, so the two can never disagree about what counts as a collision.
   * Called against the FINAL merged navigationOrder (post mergePermissions),
   * not just whatever partial slice a caller happened to submit, since a
   * partial update could otherwise collide with a value the base role
   * already had.
   */
  private assertUniqueNavSequence(navigationOrder: any) {
    if (!navigationOrder) return;
    const byValue = new Map<number, string[]>();
    for (const [key, val] of Object.entries(navigationOrder)) {
      if (typeof val !== 'number' || Number.isNaN(val)) continue;
      const keys = byValue.get(val) ?? [];
      keys.push(key);
      byValue.set(val, keys);
    }
    const duplicates = [...byValue.entries()].filter(([, keys]) => keys.length > 1);
    if (duplicates.length === 0) return;
    const numbers = duplicates.map(([v]) => v).join(', ');
    throw new CodedBadRequestException(
      'ROLES.DUPLICATE_NAV_SEQUENCE',
      `Sidebar sequence numbers must be unique. Duplicate number(s): ${numbers}.`,
      { numbers },
    );
  }

  /**
   * True for whoever is allowed to grant a permission they don't personally
   * hold — a `roles.grantAny` matrix flag rather than a hardcoded Platform Owner
   * check, so this authority can be reassigned via the permission matrix
   * itself (e.g. to a dedicated "Role Administrator" template) without a code
   * change. Only the Platform Owner system role carries it by default (seeded in
   * 05-system-roles.seed.ts) — same effective behavior as before, just
   * matrix-driven instead of identity-driven.
   */
  /**
   * Roles are made and changed by head office only, then every branch of
   * the bank uses them. A branch user (any role with a branch) may view
   * roles and give them to staff, never create, copy, change or delete one.
   * Decided by where the person works, not by a role name.
   */
  private assertHeadOffice(user: UserEntity, operation: string) {
    if (TenantScope.isPlatformUser(user) || !user.branchId) return;
    this.logSecurityEvent({
      message: `${user.email} (a branch user) tried to change roles; roles are managed by head office.`,
      operation, requester: user, context: { branchId: user.branchId },
    });
    throw new CodedForbiddenException(
      'ROLES.HEAD_OFFICE_ONLY',
      'Roles are managed by head office. Ask your bank admin to create or change a role; every branch can then use it.',
    );
  }

  /** Every permission the platform's standard bank roles carry, cached. */
  private bankCatalogue: Promise<Record<string, Record<string, true>>> | null = null;
  private async bankGrantable(): Promise<Record<string, Record<string, true>>> {
    if (!this.bankCatalogue) {
      this.bankCatalogue = (async () => {
        const templates = await this.roleRepo.find({ where: { bankId: IsNull(), isSystemRole: true } });
        const out: Record<string, Record<string, true>> = {};
        for (const t of templates) {
          if (UserReach.isPlatformRole(t)) continue;
          for (const [res, acts] of Object.entries((t.permissions ?? {}) as Record<string, any>)) {
            if (res === 'navigation' || res === 'navigationOrder' || res === 'hierarchy') continue;
            if (!acts || typeof acts !== 'object') continue;
            for (const [act, on] of Object.entries(acts as Record<string, unknown>)) {
              if (on !== true) continue;
              if (res === 'roles' && (act === 'grantAny' || act === 'manageSystem')) continue;
              (out[res] ??= {})[act] = true;
            }
          }
        }
        return out;
      })().catch((e) => { this.bankCatalogue = null; throw e; });
    }
    return this.bankCatalogue;
  }

  /**
   * What this person may switch on in a role: their own permissions, and,
   * for head office of a bank, anything the platform's standard bank roles
   * carry (so the bank admin can build counter roles for the branches
   * without holding counter work). Platform-only switches stay out.
   */
  /** Public view of grantableBy for the role editors (nothing for a branch user). */
  async grantableFor(user: UserEntity): Promise<Record<string, any>> {
    if (!TenantScope.isPlatformUser(user) && user.branchId) return {};
    return this.grantableBy(user);
  }

  private async grantableBy(user: UserEntity): Promise<Record<string, any>> {
    const mine: any = JSON.parse(JSON.stringify(user.role?.permissions ?? {}));
    if (TenantScope.isPlatformUser(user) || user.branchId || !user.bankId) return mine;
    const bank = await this.bankGrantable();
    for (const [res, acts] of Object.entries(bank)) {
      if (mine[res] === true) continue; // already everything on this resource
      if (!mine[res] || typeof mine[res] !== 'object') mine[res] = {};
      for (const act of Object.keys(acts)) mine[res][act] = true;
    }
    return mine;
  }

  private canGrantAnyPermission(user: UserEntity): boolean {
    return user.role?.permissions?.roles?.grantAny === true;
  }

  /**
   * True for whoever is allowed to edit/deactivate/delete a SYSTEM role
   * template (`roles.manageSystem`) — matrix-driven for the same reason as
   * canGrantAnyPermission above. Only Platform Owner holds it by default.
   */
  private canManageSystemRoles(user: UserEntity): boolean {
    return user.role?.permissions?.roles?.manageSystem === true;
  }

  /**
   * 🛡️ MAXIMUM PRIVILEGE BOUNDARY CHECK
   */
  private async validatePrivilegeEscalation(
    creator: UserEntity,
    requestedPermissions: any,
    operation: string,
  ) {
    if (this.canGrantAnyPermission(creator)) return;

    const creatorPermissions: any = await this.grantableBy(creator);
    const requested = requestedPermissions || {};

    // Menu visibility, menu order and the level settings are not
    // permissions: showing a menu item gives no data access by itself (the
    // resource's own permission still decides), and "manager level" /
    // "must belong to a branch" describe where a role sits. Only a platform
    // role is reserved for platform staff.
    if ((requested as any)?.hierarchy?.platformIdentity === true && !TenantScope.isPlatformUser(creator)) {
      throw new CodedForbiddenException(
        'USERS.CANNOT_ASSIGN_PLATFORM_ROLE',
        'Security Policy: You do not have clearance to assign Platform Owner or Support roles.',
      );
    }
    for (const [resource, actions] of Object.entries(requested)) {
      if (resource === 'navigation' || resource === 'navigationOrder' || resource === 'hierarchy') continue;
      if (!actions || typeof actions !== 'object') continue;
      const creatorResourcePerms = creatorPermissions[resource] || {};

      for (const [action, isGranted] of Object.entries(
        actions as Record<string, boolean>,
      )) {
        if (isGranted === true && creatorResourcePerms[action] !== true) {
          this.logSecurityEvent({
            message: `Privilege escalation attempt: ${creator.email} tried to grant '${action}' access to '${resource}', which they don't personally hold.`,
            operation,
            requester: creator,
            context: { resource, action },
          });
          throw new CodedForbiddenException(
            'ROLES.PRIVILEGE_ESCALATION_DETECTED',
            `Privilege Escalation Detected: You cannot grant '${action}' access to '${resource}'.`,
            { action, resource },
          );
        }
      }
    }
  }

  // 👥 LIST USERS HOLDING THIS ROLE — paginated, searchable, name-ascending
  async findUsersForRole(
    roleId: string,
    requester: UserEntity,
    filters: {
      limit: number;
      offset: number;
      search?: string;
      isActive?: boolean;
    },
  ) {
    // Reuses the same access check as findOne — a role must be visible to this
    // requester (global template, or their own bank's custom role) before its
    // membership can be listed.
    await this.findOne(roleId, requester);

    const { limit, offset, search, isActive } = filters;
    const isPlatformOwner = TenantScope.isPlatformUser(requester);

    const query = this.userRepo
      .createQueryBuilder('user')
      .leftJoin('user.role', 'role')
      // Same role can be held by staff across many branches — branchId alone
      // (already selected below) is a raw UUID no viewer of this list can
      // place without opening each user individually.
      .leftJoin('user.branch', 'branch')
      .select([
        'user.id',
        'user.firstName',
        'user.middleName',
        'user.lastName',
        'user.email',
        'user.username',
        'user.staffId',
        'user.phoneNumber',
        'user.bankId',
        'user.branchId',
        'user.isActive',
        'user.createdAt',
        'user.roleId',
        'user.roleType',
        'role.id',
        'role.name',
        'role.role',
        'branch.id',
        'branch.name',
      ])
      .where('user.roleId = :roleId', { roleId });

    // 🛡️ Defense in depth: a system role's id can be shared across many banks'
    // users, so a bank-scoped viewer must never see another bank's membership.
    if (!isPlatformOwner) {
      query.andWhere('user.bankId = :bankId', { bankId: requester.bankId });
    }

    if (search) {
      query.andWhere(
        '(user.firstName ILIKE :s OR user.lastName ILIKE :s OR user.email ILIKE :s OR user.username ILIKE :s)',
        { s: `%${search}%` },
      );
    }

    if (isActive !== undefined) {
      query.andWhere('user.isActive = :isActive', { isActive });
    }

    query
      .orderBy('user.firstName', 'ASC')
      .addOrderBy('user.lastName', 'ASC')
      .take(limit)
      .skip(offset);

    const [data, total] = await query.getManyAndCount();

    return {
      success: true,
      data,
      meta: { total, limit, offset, hasMore: offset + data.length < total },
    };
  }

  async updateStatus(id: string, dto: { isActive: boolean }, user: UserEntity) {
    const role = await this.roleRepo.findOne({ where: { id } });
    if (!role) throw new CodedNotFoundException('ROLES.NOT_FOUND', 'Role not found.');

    this.assertBankAccessLogged(
      user,
      role.bankId,
      'a role belonging to another institution',
      'RolesService.updateStatus',
    );
    this.assertHeadOffice(user, 'RolesService.updateStatus');
    if (role.isSystemRole && !this.canManageSystemRoles(user)) {
      this.logSecurityEvent({
        message: `${user.email} attempted to deactivate/activate system role '${role.role}' without manageSystem authority.`,
        operation: 'RolesService.updateStatus',
        requester: user,
        context: { roleId: id, roleSlug: role.role },
      });
      throw new CodedForbiddenException(
        'ROLES.SYSTEM_ROLE_CANNOT_DEACTIVATE',
        'System roles cannot be deactivated. Please duplicate this role and modify the custom version instead.',
      );
    }
    const wasActive = role.isActive;
    role.isActive = dto.isActive;
    role.updatedBy = user.id;
    const saved = await this.roleRepo.save(role);

    await this.changeLogService.record({
      resource: 'role',
      entityId: id,
      before: { isActive: wasActive },
      after: { isActive: dto.isActive },
      trackedFields: ['isActive'],
      bankId: role.bankId,
      userId: user.id,
    });

    return saved;
  }

  /** This role's own field-level edit/status-change history, most recent
   * first — see EntityChangeLogEntity's own doc comment. */
  async getChangeLog(
    id: string,
    filters: { limit: number; offset: number; dateFrom?: string; dateTo?: string },
  ) {
    return this.changeLogService.list('role', id, filters);
  }
}
