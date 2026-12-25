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
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';

import { ButtonComponent } from '../../ui/button/button.component';
import { ModalShellComponent } from '../../ui/modal-shell/modal-shell.component';
import { ConfirmModalComponent } from '../confirm-modal/confirm-modal.component';
import { PermissionMatrixComponent } from '../../ui/permission-matrix/permission-matrix.component';
import { AuthService } from '../../../../features/auth/auth.service';
import { getFieldErrorMessage } from '../../../utils/validation.util';
import { uniqueNavSequenceValidator } from '../../../utils/unique-sequence.validator';

import {
  PERMISSION_RESOURCES, NAVIGATION_RESOURCES, getSensitiveGrantLabels,
} from '../../../models/role.model';

@Component({
  selector: 'app-role-onboard-modal',
  standalone: true,
  imports: [
    CommonModule, ReactiveFormsModule, TranslateModule,
    DialogModule, InputTextModule,
    ButtonComponent, ModalShellComponent, ConfirmModalComponent, PermissionMatrixComponent,
    ],
  templateUrl: './role-onboard-modal.component.html',
})
export class RoleOnboardModalComponent implements OnInit, OnDestroy, OnChanges {
  @Input() visible = false;
  @Input() bankId!: string;

  /** Bank roles never show the Platform section; a bank user always makes a bank role. */
  get matrixScope(): 'bank' | 'platform' {
    return this.bankId || this.authService.getUserProfile()?.hierarchyLevel !== 'L1' ? 'bank' : 'platform';
  }
  @Input() roleData: any = null;

  @Output() visibleChange  = new EventEmitter<boolean>();
  @Output() onRoleCreated    = new EventEmitter<any>();

  private http         = inject(HttpClient);
  private fb            = inject(FormBuilder);
  private messageService = inject(MessageService);
  private cdr           = inject(ChangeDetectorRef);
  private authService   = inject(AuthService);
  private translate     = inject(TranslateService);
  private destroy$      = new Subject<void>();

  public isSubmitting = false;
  public isEditMode   = false;
  public roleForm!: FormGroup;
  public serverError: string | null = null;

  // Escalation confirm — mirrors role-general.component.ts's own gate: an
  // editor without roles.grantAny can only save permissions they already
  // hold themselves anyway (backend-enforced regardless), but a sensitive
  // (escalation-tier) action they DO hold and are about to grant to someone
  // else still gets a named, explicit confirmation before it's saved.
  public showEscalationConfirm = false;
  public escalationLabels: string[] = [];

  ngOnInit() {
    this.initForm();
    // Head office may switch on any bank permission; rebuild once known.
    this.authService.loadGrantable().pipe(takeUntil(this.destroy$)).subscribe(() => { if (!this.roleForm?.dirty) this.initForm(); });
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['visible']?.currentValue === true) {
      this.serverError = null;
      this.showEscalationConfirm = false;
      if (this.roleData) {
        this.isEditMode = true;
        this.initForm();
      } else {
        this.isEditMode = false;
        this.initForm();
      }
    }
  }

  public get permissionsFormGroup(): FormGroup {
    return this.roleForm.get('permissions') as FormGroup;
  }

  /** Same canonical resource/action list + per-caller-permission disabling
   * as role-general.component.ts's own initForm() — see role.model.ts's
   * class doc comment for why these two are the only two places either
   * reads its option list from. */
  private initForm() {
    const canGrantAnyPermission = this.authService.hasPermission('roles', 'grantAny');

    const navValue = this.roleData?.permissions?.navigation;
    const navControls: Record<string, any> = {};
    NAVIGATION_RESOURCES.forEach(nav => {
      const canEdit = canGrantAnyPermission || this.authService.canGrantNavPermission(nav.key);
      // The "null means visible" backward-compat default (role-general.
      // component.ts's own initForm()) exists for an EXISTING role that
      // predates the navigation-restriction feature — it must keep reading
      // as fully visible rather than suddenly appearing locked down. A
      // brand-new role has no such history to preserve: defaulting it to
      // "everything visible" would silently propose granting nav items the
      // creator doesn't hold themselves, which the backend's privilege-
      // escalation guard correctly rejects the moment they save. New roles
      // start from nothing and the creator opts in explicitly instead.
      // 'dashboard' safety net (edit-mode branch only — see NAVIGATION_
      // RESOURCES' own doc comment): an absent key must read as checked for
      // this one item, not unchecked, since it can't have been retroactively
      // saved into a role from before 2026-08-23.
      const currentVal = !this.isEditMode
        ? false
        : (navValue == null ? true : (nav.key in navValue ? !!navValue[nav.key] : nav.key === 'dashboard'));
      navControls[nav.key] = [{ value: currentVal, disabled: !canEdit }];
    });
    const navigationGroup = this.fb.group(navControls);

    // Per-role sidebar sequence — see NavResourceDef.order's own doc
    // comment. A brand-new role, same as an un-customized existing one,
    // just starts from each item's NAVIGATION_RESOURCES default; the
    // creator can override any of them before saving.
    const navOrderValue = this.roleData?.permissions?.navigationOrder;
    const navOrderControls: Record<string, any> = {};
    NAVIGATION_RESOURCES.forEach(nav => {
      const canEdit = canGrantAnyPermission || this.authService.canGrantNavPermission(nav.key);
      const currentOrder = navOrderValue?.[nav.key] ?? nav.order;
      navOrderControls[nav.key] = [{ value: currentOrder, disabled: !canEdit }];
    });
    const navigationOrderGroup = this.fb.group(navOrderControls, { validators: uniqueNavSequenceValidator() });

    const permissionsConfig: Record<string, any> = { navigation: navigationGroup, navigationOrder: navigationOrderGroup };

    PERMISSION_RESOURCES.forEach(res => {
      const group: Record<string, any> = {};
      res.actions.forEach(action => {
        // Level traits are role settings, not access: any editor may set them,
        // except "platform role", which only the platform can give.
        const platformLevel = this.authService.getUserProfile()?.hierarchyLevel === 'L1';
        const canEdit = res.key === 'hierarchy'
          ? (action.key !== 'platformIdentity' || canGrantAnyPermission || platformLevel)
          : (canGrantAnyPermission || this.authService.canGrant(res.key, action.key));
        const currentVal = this.roleData?.permissions?.[res.key]?.[action.key] ?? false;
        group[action.key] = [{ value: currentVal, disabled: !canEdit }];
      });
      permissionsConfig[res.key] = this.fb.group(group);
    });

    this.roleForm = this.fb.group({
      name:        [this.roleData?.name || '', Validators.required],
      slug:        [{ value: this.roleData?.role || '', disabled: this.isEditMode }, [Validators.required, Validators.pattern(/^[A-Z0-9_]+$/)]],
      description: [this.roleData?.description || ''],
      permissions: this.fb.group(permissionsConfig),
    });

    if (!this.isEditMode) {
      this.roleForm.get('slug')?.enable();
    }
  }

  public generateSlug() {
    const name = this.roleForm.get('name')?.value;
    if (name && !this.isEditMode) {
      this.roleForm.get('slug')?.setValue(
        name.toUpperCase().trim().replace(/\s+/g, '_').replace(/[^A-Z0-9_]/g, '')
      );
    }
  }

  public closeModal() {
    this.visible = false;
    this.visibleChange.emit(false);
    this.serverError = null;
    this.showEscalationConfirm = false;
    this.roleForm.reset();
  }

  public submitRole() {
    if (this.roleForm.invalid) {
      this.roleForm.markAllAsTouched();
      this.cdr.detectChanges();
      return;
    }

    // Name every sensitive (escalation-tier) permission this save would
    // grant, and ask for one explicit confirmation before it goes through —
    // same gate as role-general.component.ts's saveChanges().
    const labels = getSensitiveGrantLabels(this.permissionsFormGroup.getRawValue());
    if (labels.length > 0 && !this.showEscalationConfirm) {
      this.escalationLabels = labels;
      this.showEscalationConfirm = true;
      return;
    }
    this.showEscalationConfirm = false;

    this.serverError = null;
    this.isSubmitting = true;
    const payload = {
      ...this.roleForm.getRawValue(), // includes disabled controls
    };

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
          detail: this.translate.instant(this.isEditMode ? 'PERMISSIONS.TOASTS.ROLE_UPDATED' : 'PERMISSIONS.TOASTS.ROLE_CREATED'),
        });
        this.onRoleCreated.emit(res.data || res);
        this.closeModal();
      },
      error: (err) => {
        this.serverError = err.error?.message || this.translate.instant('PERMISSIONS.TOASTS.SAVE_FAILED');
        this.messageService.add({
          severity: 'error',
          summary: this.translate.instant('COMMON.ERROR'),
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
    const ctrl = this.roleForm.get(field);
    if (!ctrl?.errors) return '';
    return getFieldErrorMessage(ctrl, this.translate.instant(labelKey), this.translate);
  }
}
