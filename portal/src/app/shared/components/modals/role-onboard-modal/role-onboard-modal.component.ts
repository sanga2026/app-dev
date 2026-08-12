import {
  Component, EventEmitter, Input, Output,
  OnInit, OnDestroy, OnChanges, SimpleChanges,
  inject, ChangeDetectorRef,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { InputTextModule } from 'primeng/inputtext';
import { TooltipModule } from 'primeng/tooltip';

import { ButtonComponent } from '../../ui/button/button.component';
import { ModalShellComponent } from '../../ui/modal-shell/modal-shell.component';
import { AuthService } from '../../../../features/auth/auth.service';
import { scrollToFirstInvalidField } from '../../../../core/utils/form-scroll.util';
import {
  PERMISSION_RESOURCES, NAVIGATION_RESOURCES,
  PermissionResourceDef as ResourceDef, NavResourceDef,
} from '../../../models/role.model';
import { getFieldErrorMessage } from '../../../utils/validation.util';

const ALL_RESOURCES = PERMISSION_RESOURCES;
const NAV_RESOURCES: NavResourceDef[] = NAVIGATION_RESOURCES;

@Component({
  selector: 'app-role-onboard-modal',
  standalone: true,
  imports: [
    CommonModule, ReactiveFormsModule, TranslateModule,
    InputTextModule, TooltipModule, ButtonComponent, ModalShellComponent,
  ],
  templateUrl: './role-onboard-modal.component.html',
})
export class RoleOnboardModalComponent implements OnInit, OnDestroy, OnChanges {
  @Input() visible = false;
  @Input() bankId!: string;
  @Input() roleData: any = null;

  @Output() visibleChange  = new EventEmitter<boolean>();
  // Fires on both create and edit — named onRoleCreated to match what both
  // real callers (roles.component.html, bank-roles.component.html) already
  // bind to; a prior onRoleSaved name here didn't match either binding, so
  // Angular silently fell back to an unfired native DOM event and neither
  // list ever refreshed after a role was created.
  @Output() onRoleCreated  = new EventEmitter<any>();

  private http         = inject(HttpClient);
  private fb           = inject(FormBuilder);
  private messageService = inject(MessageService);
  private cdr          = inject(ChangeDetectorRef);
  private authService  = inject(AuthService);
  private translate    = inject(TranslateService);
  private destroy$     = new Subject<void>();

  public isSubmitting = false;
  public isEditMode   = false;
  public roleForm!: FormGroup;

  // Expose to template
  public readonly allResources = ALL_RESOURCES;
  public readonly navResources  = NAV_RESOURCES;

  /** Resources grouped for the template */
  public get resourceGroups(): string[] {
    return [...new Set(ALL_RESOURCES.map(r => r.group))];
  }
  public resourcesInGroup(group: string): ResourceDef[] {
    return ALL_RESOURCES.filter(r => r.group === group);
  }

  ngOnInit()    { this.initForm(); }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['visible']?.currentValue === true) {
      if (this.roleData) {
        this.isEditMode = true;
        if (this.roleForm) this.populateForm(this.roleData);
      } else {
        this.isEditMode = false;
        this.roleForm?.reset();
      }
    }
  }

  private initForm() {
    // Navigation group
    const navGroup: Record<string, any> = {};
    NAV_RESOURCES.forEach(nav => { navGroup[nav.key] = [false]; });

    // Permission groups per resource — each action disabled if caller lacks it
    const permissionsConfig: Record<string, any> = {
      navigation: this.fb.group(navGroup),
    };

    // Whoever holds roles.grantAny is the platform's role administrator and
    // must be able to configure any resource permission for any role —
    // mirrors the backend's RolesService.canGrantAnyPermission, which
    // bypasses the same escalation check (see role-general.component.ts for
    // the fuller rationale). Only Super Admin carries this flag by default.
    const canGrantAnyPermission = this.authService.hasPermission('roles', 'grantAny');

    ALL_RESOURCES.forEach(res => {
      const actionGroup: Record<string, any> = {};
      res.actions.forEach(act => {
        const callerHas = canGrantAnyPermission || this.authService.hasPermission(res.key, act.key);
        actionGroup[act.key] = [{ value: false, disabled: !callerHas }];
      });
      permissionsConfig[res.key] = this.fb.group(actionGroup);
    });

    this.roleForm = this.fb.group({
      name:        ['', [Validators.required, Validators.maxLength(100)]],
      slug:        ['', [Validators.required, Validators.pattern(/^[A-Z0-9_]+$/), Validators.maxLength(50)]],
      description: [''],
      permissions: this.fb.group(permissionsConfig),
    });
  }

  private populateForm(data: any) {
    if (!this.roleForm) return;
    this.roleForm.get('slug')?.enable();
    this.roleForm.patchValue({
      name:        data.name,
      slug:        data.role,
      description: data.description,
    });
    if (this.isEditMode) this.roleForm.get('slug')?.disable();

    if (data.permissions) {
      const permsGroup = this.roleForm.get('permissions') as FormGroup;
      Object.keys(data.permissions).forEach(resource => {
        if (permsGroup.contains(resource)) {
          permsGroup.get(resource)?.patchValue(data.permissions[resource]);
        }
      });
    }
  }

  public generateSlug() {
    const name = this.roleForm.get('name')?.value;
    if (name) {
      this.roleForm.get('slug')?.setValue(
        name.toUpperCase().trim().replace(/\s+/g, '_').replace(/[^A-Z0-9_]/g, '')
      );
    }
  }

  /** Grant or revoke all actions for a resource row */
  public toggleAllActions(resourceKey: string, grant: boolean) {
    const group = this.roleForm.get(['permissions', resourceKey]) as FormGroup;
    if (!group) return;
    Object.keys(group.controls).forEach(action => {
      const ctrl = group.get(action);
      if (ctrl && !ctrl.disabled) ctrl.setValue(grant);
    });
  }

  public closeModal() {
    this.visible = false;
    this.visibleChange.emit(false);
    this.roleForm.reset();
  }

  public submitRole() {
    if (this.roleForm.invalid) {
      this.roleForm.markAllAsTouched();
      this.cdr.detectChanges();
      scrollToFirstInvalidField(document.body);
      return;
    }
    this.isSubmitting = true;
    const payload = this.roleForm.getRawValue(); // includes disabled controls

    const request$ = this.isEditMode && this.roleData?.id
      ? this.http.patch(`/roles/${this.roleData.id}`, payload)
      : this.http.post(`/roles`, payload);

    request$.pipe(
      takeUntil(this.destroy$),
      finalize(() => { this.isSubmitting = false; this.cdr.detectChanges(); }),
    ).subscribe({
      next: (res: any) => {
        this.messageService.add({
          severity: 'success',
          summary: this.translate.instant('COMMON.SUCCESS'),
          detail: this.isEditMode ? this.translate.instant('PERMISSIONS.TOASTS.ROLE_UPDATED') : this.translate.instant('PERMISSIONS.TOASTS.ROLE_CREATED'),
        });
        this.onRoleCreated.emit(res.data || res);
        this.closeModal();
      },
      error: (err) => {
        this.messageService.add({
          severity: 'error',
          summary: this.translate.instant('COMMON.FAILED'),
          detail: err.error?.message || this.translate.instant('PERMISSIONS.TOASTS.SAVE_FAILED'),
        });
      },
    });
  }

  public isFieldInvalid(field: string): boolean {
    const ctrl = this.roleForm.get(field);
    return !!(ctrl?.invalid && (ctrl.dirty || ctrl.touched));
  }

  public errorMsg(field: string, labelKey: string): string {
    return getFieldErrorMessage(this.roleForm.get(field), this.translate.instant(labelKey), this.translate);
  }
}
