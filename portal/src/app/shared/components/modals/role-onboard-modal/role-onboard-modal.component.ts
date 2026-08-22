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
import { PermissionMatrixComponent } from '../../ui/permission-matrix/permission-matrix.component';
import { ConfirmModalComponent } from '../confirm-modal/confirm-modal.component';
import { AuthService } from '../../../../features/auth/auth.service';
import { scrollToFirstInvalidField } from '../../../../core/utils/form-scroll.util';
import { PERMISSION_RESOURCES, NAVIGATION_RESOURCES, getSensitiveGrantLabels } from '../../../models/role.model';
import { getFieldErrorMessage } from '../../../utils/validation.util';

const ALL_RESOURCES = PERMISSION_RESOURCES;
const NAV_RESOURCES = NAVIGATION_RESOURCES;

@Component({
  selector: 'app-role-onboard-modal',
  standalone: true,
  imports: [
    CommonModule, ReactiveFormsModule, TranslateModule,
    InputTextModule, TooltipModule, ButtonComponent, ModalShellComponent,
    PermissionMatrixComponent, ConfirmModalComponent,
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
  /** Backend save error (e.g. duplicate name/slug), surfaced inline above
   * the form in addition to the usual toast — see submitRole()'s error
   * handler. Cleared on every new submit attempt. */
  public serverError: string | null = null;
  /** Set when submitRole() finds the form grants an escalation-tier
   * permission (PermissionActionDef.sensitive) — routes through a
   * confirmation prompt (see the modal in the template) instead of saving
   * immediately, mirroring the backend's own privilege-escalation caution
   * without duplicating its actual enforcement logic. */
  public showEscalationConfirm = false;
  public escalationLabels: string[] = [];

  public get permissionsFormGroup(): FormGroup {
    return this.roleForm.get('permissions') as FormGroup;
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
    // the fuller rationale). Only Platform Owner carries this flag by default.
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

  public closeModal() {
    this.visible = false;
    this.visibleChange.emit(false);
    this.roleForm.reset();
    this.serverError = null;
    this.showEscalationConfirm = false;
  }

  public submitRole() {
    this.serverError = null;
    if (this.roleForm.invalid) {
      this.roleForm.markAllAsTouched();
      this.cdr.detectChanges();
      scrollToFirstInvalidField(document.body);
      return;
    }

    const labels = getSensitiveGrantLabels(this.permissionsFormGroup.getRawValue(), ALL_RESOURCES);
    if (labels.length > 0 && !this.showEscalationConfirm) {
      this.escalationLabels = labels;
      this.showEscalationConfirm = true;
      return;
    }

    this.showEscalationConfirm = false;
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
        this.serverError = err.error?.message || this.translate.instant('PERMISSIONS.TOASTS.SAVE_FAILED');
        this.messageService.add({
          severity: 'error',
          summary: this.translate.instant('COMMON.FAILED'),
          detail: this.serverError!,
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
