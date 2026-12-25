import { Component, Input, Output, EventEmitter, inject, OnInit, OnChanges, OnDestroy, SimpleChanges, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { Router } from '@angular/router';
import { Subject, interval } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { ButtonComponent } from '../../../../../../shared/components/ui/button/button.component';
import { ConfirmModalComponent } from '../../../../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { PermissionMatrixComponent } from '../../../../../../shared/components/ui/permission-matrix/permission-matrix.component';
import { HasPermissionDirective } from '../../../../../../shared/directives/has-permission.directive';
import { AuthService } from '../../../../../auth/auth.service'; // 🚀 IMPORT AUTH SERVICE
import { ToastModule } from 'primeng/toast';
import { TooltipModule } from 'primeng/tooltip';
import { PERMISSION_RESOURCES, NAVIGATION_RESOURCES, getSensitiveGrantLabels, permissionTally } from '../../../../../../shared/models/role.model';
import { uniqueNavSequenceValidator } from '../../../../../../shared/utils/unique-sequence.validator';
import { RecordLockService } from '../../../../../../shared/services/record-lock.service';
import { AuditTrailComponent } from '../../../../../../shared/components/ui/audit-trail/audit-trail.component';
import { RoleCopyModalComponent } from '../../../../../../shared/components/modals/role-copy-modal/role-copy-modal.component';

@Component({
  selector: 'app-role-general',
  standalone: true,
  imports: [
    CommonModule, ReactiveFormsModule, TranslateModule, ButtonComponent, ConfirmModalComponent,
    HasPermissionDirective, ToastModule, TooltipModule, AuditTrailComponent, PermissionMatrixComponent, RoleCopyModalComponent,
    ],
  templateUrl: './role-general.component.html'
})
export class RoleGeneralComponent implements OnInit, OnChanges, OnDestroy {
  @Input() role: any;
  @Input() bankId!: string;
  @Output() refreshData = new EventEmitter<void>();

  private http = inject(HttpClient);
  private fb = inject(FormBuilder);
  private messageService = inject(MessageService);
  private translate = inject(TranslateService);
  private router = inject(Router);
  readonly authService = inject(AuthService); // public so template can call hasPermission()
  private recordLockService = inject(RecordLockService);
  private cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();

  public isEditing = false;
  public isSaving = false;
  public isDeleting = false;
  public showDeleteModal = false;
  public showCopy = false;
  public roleForm!: FormGroup;
  /** Backend save error surfaced inline, same reasoning as the Create Role
   * modal's identical field. */
  public serverError: string | null = null;
  /** Same escalation-confirmation gate as the Create Role modal — see
   * getSensitiveGrantLabels()'s own doc comment for why this is a shared
   * pure function rather than duplicated per screen. */
  public showEscalationConfirm = false;
  public escalationLabels: string[] = [];

  public get permissionsFormGroup(): FormGroup {
    return this.roleForm.get('permissions') as FormGroup;
  }

  // Single source of truth shared with the Create Role modal
  // (role-onboard-modal.component.ts) — see role.model.ts for the full
  // resource/action/description list and why each resource has the actions
  // it has. Both editors now read from the exact same definition so they can
  // never show different option sets again.
  public systemResources = PERMISSION_RESOURCES;
  public navigationResources = NAVIGATION_RESOURCES;

  /** Switched on / available in this editor's scope — the same count the editor and the role cards show. */
  public get tally(): { granted: number; total: number } {
    return permissionTally(this.role?.permissions, this.matrixScope);
  }

  /** Platform-level signed-in user (no bank). */
  private get isPlatformLevel(): boolean {
    return this.authService.getUserProfile()?.hierarchyLevel === 'L1';
  }

  /** Bank users and bank roles never see the Platform section. */
  public get matrixScope(): 'bank' | 'platform' {
    return this.role?.bankId || !this.isPlatformLevel ? 'bank' : 'platform';
  }

  /** Level traits shown as chips: platform role, manager level, must belong to a branch. */
  public get traits(): string[] {
    const h = this.role?.permissions?.hierarchy ?? {};
    const out: string[] = [];
    if (h.platformIdentity) out.push('PLATFORM');
    if (h.managerTier) out.push('MANAGER');
    if (h.branchLevel) out.push('BRANCH');
    return out;
  }

  /** Menu items this role shows (an unconfigured menu shows everything). */
  public get menuOnCount(): number {
    const nav = this.role?.permissions?.navigation;
    if (nav == null) return this.navigationResources.length;
    return this.navigationResources.filter(n => n.key in nav ? !!nav[n.key] : n.key === 'dashboard').length;
  }

  /** A Standard role is deleted only by a platform-level user with manageSystem (the API checks the same). */
  public get canDelete(): boolean {
    return !this.role?.isSystemRole || (this.authService.hasPermission('roles', 'manageSystem') && this.isPlatformLevel);
  }

  ngOnInit() {
    this.initForm();
    // Head office may switch on any bank permission; rebuild once known.
    this.authService.loadGrantable().pipe(takeUntil(this.destroy$)).subscribe(() => { if (!this.isEditing) this.initForm(); });
    // Keep the edit lock alive while the form stays open.
    interval(180_000).pipe(takeUntil(this.destroy$)).subscribe(() => {
      if (this.isEditing && this.role?.id) {
        this.recordLockService.heartbeat('roles', this.role.id, this.role?.name)
          .pipe(takeUntil(this.destroy$))
          .subscribe({ error: () => {} });
      }
    });
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['role'] && !changes['role'].firstChange) {
      this.initForm();
    }
  }

  ngOnDestroy() {
    if (this.isEditing && this.role?.id) {
      this.recordLockService.release('roles', this.role.id).subscribe({ error: () => {} });
    }
    this.destroy$.next();
    this.destroy$.complete();
  }

private initForm() {
  // Editors can only grant/edit permissions they themselves hold
  // (validated again server-side by RolesService.validatePrivilegeEscalation) —
  // EXCEPT whoever holds the roles.grantAny matrix flag, the platform's role
  // administrator, who must be able to configure any resource permission for
  // any role (e.g. granting a Bank Admin role "loans:approve"), even though
  // their own account deliberately has no operational access to loans/
  // customers/accounting themselves. The backend bypasses the escalation
  // check the same way (RolesService.canGrantAnyPermission) — this mirrors
  // that so the UI doesn't grey out toggles the server would have accepted
  // anyway. Only Platform Owner carries this flag by default (05_system_roles.seed.ts).
  const canGrantAnyPermission = this.authService.hasPermission('roles', 'grantAny');

  // ── Navigation group ─────────────────────────────────────────────────────
  // A role whose `navigation` block was never configured at all (null/
  // undefined — distinct from an explicit {} or per-key false) means "not
  // yet restricted", so every item defaults to visible. Once ANY key has
  // been explicitly set, an absent key on that same object defaults to
  // false (deliberately restrictive from that point on). This must match
  // the previous view-mode-only "null = all visible" default exactly — both
  // view and edit now render from this same seeded form value.
  const navValue = this.role?.permissions?.navigation;
  const navControls: Record<string, any> = {};
  // Per-role sidebar sequence — see NavResourceDef.order's own doc comment.
  // An un-customized role has no `navigationOrder` block at all yet, so
  // every item falls back to its NAVIGATION_RESOURCES default, matching
  // the sidebar's own fallback in main-layout.component.ts's buildMenu().
  const navOrderValue = this.role?.permissions?.navigationOrder;
  const navOrderControls: Record<string, any> = {};
  this.navigationResources.forEach(nav => {
    // Can this editor change this nav item?
    const canEdit = canGrantAnyPermission || this.authService.canGrantNavPermission(nav.key);
    // 'dashboard' safety net — see NAVIGATION_RESOURCES' own doc comment:
    // an absent key must read as checked for this one item, not unchecked,
    // since it can't have been retroactively saved into a role from before
    // 2026-08-23. Every other key keeps the normal "absent = unchecked"
    // default once navValue is non-null.
    const currentVal = navValue == null
      ? true
      : (nav.key in navValue ? !!navValue[nav.key] : nav.key === 'dashboard');
    navControls[nav.key] = [{ value: currentVal, disabled: !canEdit }];
    const currentOrder = navOrderValue?.[nav.key] ?? nav.order;
    navOrderControls[nav.key] = [{ value: currentOrder, disabled: !canEdit }];
  });
  const navigationGroup = this.fb.group(navControls);
  const navigationOrderGroup = this.fb.group(navOrderControls, { validators: uniqueNavSequenceValidator() });

  const permissionsConfig: Record<string, any> = { navigation: navigationGroup, navigationOrder: navigationOrderGroup };

  // ── Data access groups ───────────────────────────────────────────────────
  // Each resource's own real action set (from role.model.ts) — not a fixed
  // ['read','create','update','delete'] for every resource, which used to
  // silently hide loans:approve/disburse/reject/repay, users:changepassword,
  // roles:grantAny/manageSystem, tickets:agent etc. from this editor entirely.
  this.systemResources.forEach(res => {
    const group: Record<string, any> = {};
    res.actions.forEach(action => {
      // Level traits (manager level, must belong to a branch) are settings of
      // the role, not access, so any editor may change them — except
      // "platform role", which only the platform can give.
      const canEdit = res.key === 'hierarchy'
        ? (action.key !== 'platformIdentity' || canGrantAnyPermission || this.isPlatformLevel)
        : (canGrantAnyPermission || this.authService.canGrant(res.key, action.key));
      const currentVal = this.role?.permissions?.[res.key]?.[action.key] ?? false;
      group[action.key] = [{ value: currentVal, disabled: !canEdit }];
    });
    permissionsConfig[res.key] = this.fb.group(group);
  });

  this.roleForm = this.fb.group({
    name:        [this.role?.name        || '', [Validators.required, Validators.maxLength(100)]],
    description: [this.role?.description || ''],
    permissions: this.fb.group(permissionsConfig),
  });
}


  public toggleEdit() {
    this.serverError = null;
    if (!this.isEditing) {
      this.recordLockService.acquire('roles', this.role.id, this.role?.name, this.bankId)
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: () => { this.isEditing = true; this.cdr.detectChanges(); },
          error: (err) => {
            this.messageService.add({
              severity: 'error',
              summary: this.translate.instant('COMMON.ERROR'),
              detail: err?.error?.message || this.translate.instant('ROLE_DETAIL.GENERAL.TOASTS.UPDATE_FAILED'),
            });
            this.cdr.detectChanges();
          },
        });
      return;
    }
    this.isEditing = false;
    this.initForm();
    this.cdr.detectChanges();
    this.recordLockService.release('roles', this.role.id).pipe(takeUntil(this.destroy$)).subscribe({ error: () => {} });
  }

  public saveChanges() {
    this.serverError = null;

    // Sequence-uniqueness is enforced live via uniqueNavSequenceValidator()
    // on the navigationOrder FormGroup (see initForm()) — this is the UI-side
    // half of the check; RolesService.create()/update() enforces the same
    // rule server-side as the authoritative guard.
    if (this.permissionsFormGroup.get('navigationOrder')?.invalid) {
      this.serverError = this.translate.instant('ROLE_DETAIL.GENERAL.DUPLICATE_SEQUENCE_BLOCKS_SAVE');
      this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: this.serverError! });
      return;
    }

    const labels = getSensitiveGrantLabels(this.permissionsFormGroup.getRawValue());
    if (labels.length > 0 && !this.showEscalationConfirm) {
      this.escalationLabels = labels;
      this.showEscalationConfirm = true;
      return;
    }
    this.showEscalationConfirm = false;

    this.isSaving = true;
    const payload = {
      ...this.roleForm.getRawValue(),
    };

    this.http.patch(`/roles/${this.role.id}`, payload)
      .pipe(takeUntil(this.destroy$), finalize(() => this.isSaving = false))
      .subscribe({
        next: () => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('ROLE_DETAIL.GENERAL.TOASTS.SAVED_TITLE'),
            detail: this.translate.instant('ROLE_DETAIL.GENERAL.TOASTS.SAVED') });
          this.isEditing = false;
          this.refreshData.emit();
          // Refresh the current user's permissions in localStorage so sidebar/guards
          // reflect the new matrix immediately without requiring a re-login
          this.authService.refreshPermissions().subscribe();
        },
        error: (err) => {
          this.serverError = err.error?.message || this.translate.instant('ROLE_DETAIL.GENERAL.TOASTS.UPDATE_FAILED');
          this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: this.serverError! });
        }
      });
  }

  public executeDelete() {
    this.isDeleting = true;
    this.http.delete(`/roles/${this.role.id}`)
      .pipe(takeUntil(this.destroy$), finalize(() => this.isDeleting = false))
      .subscribe({
        next: () => {
          this.messageService.add({
            severity: 'success',
            summary: this.translate.instant('ROLE_DETAIL.GENERAL.TOASTS.TERMINATED_TITLE'),
            detail: this.translate.instant('ROLE_DETAIL.GENERAL.TOASTS.DELETED'),
          });
          // Back to wherever roles are listed for this user.
          if (this.isPlatformLevel && this.bankId) this.router.navigate(['/banks', this.bankId], { queryParams: { tab: 'roles' } });
          else this.router.navigate(['/roles']);
        },
        error: (err) => {
          this.messageService.add({
            severity: 'error',
            summary: this.translate.instant('ROLE_DETAIL.GENERAL.TOASTS.DELETE_FAILED_TITLE'),
            detail: err?.error?.message || this.translate.instant('ROLE_DETAIL.GENERAL.TOASTS.DELETE_FAILED'),
          });
          this.showDeleteModal = false;
        }
      });
  }
}