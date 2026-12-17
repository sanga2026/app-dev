import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { AuthService } from '../auth.service';
import { AppValidators } from '../../../core/utils/app-validators.util';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';

@Component({
  selector: 'app-change-password',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TranslateModule, ButtonComponent],
  templateUrl: './change-password.component.html',
})
export class ChangePasswordComponent {
  private authService = inject(AuthService);
  private router = inject(Router);
  private messageService = inject(MessageService);
  private translate = inject(TranslateService);

  // Drives the page copy — a user forced here (admin-issued/initial
  // password) sees an explanatory message; someone who reached this route
  // voluntarily with a password of their own choosing already just sees a
  // plain "set a new password" framing.
  public readonly isRequired = !!this.authService.getUserProfile()?.mustChangePassword;

  public showCurrentPassword = false;
  public showNewPassword = false;
  public showConfirmPassword = false;
  public isSaving = false;

  public form = { currentPassword: '', newPassword: '', confirmPassword: '' };
  public errors: Record<string, string> = {};

  public onSubmit(): void {
    if (!this.validate()) return;
    this.isSaving = true;

    const profile = this.authService.getUserProfile();
    this.authService.updatePassword(profile.id, {
      currentPassword: this.form.currentPassword,
      newPassword: this.form.newPassword,
    }).subscribe({
      next: () => {
        this.isSaving = false;
        this.messageService.add({ severity: 'success', summary: this.translate.instant('MESSAGES.SUCCESS_TITLE'), detail: this.translate.instant('CHANGE_PASSWORD.SUCCESS_DETAIL') });
        setTimeout(() => this.router.navigate([this.authService.resolvePostLoginRoute()]), 700);
      },
      error: (err) => {
        this.isSaving = false;
        // Hacker-Free: wipe credentials from memory regardless of outcome.
        this.form = { currentPassword: '', newPassword: '', confirmPassword: '' };
        this.messageService.add({ severity: 'error', summary: this.translate.instant('MESSAGES.ERROR_TITLE'), detail: err.error?.message || this.translate.instant('MESSAGES.CHECK_FORM_ERRORS') });
      },
    });
  }

  public onLogout(): void {
    this.authService.logout();
  }

  private validate(): boolean {
    this.errors = {};

    if (!this.form.currentPassword) {
      this.errors['currentPassword'] = 'MESSAGES.CURRENT_PWD_REQUIRED';
    }
    if (!AppValidators.isStrongPassword(this.form.newPassword)) {
      this.errors['newPassword'] = 'MESSAGES.WEAK_PASSWORD_DETAIL';
    }
    if (this.form.currentPassword && this.form.currentPassword === this.form.newPassword) {
      this.errors['newPassword'] = 'MESSAGES.PWD_SAME_DETAIL';
    }
    if (this.form.newPassword !== this.form.confirmPassword) {
      this.errors['confirmPassword'] = 'MESSAGES.PWD_MISMATCH_DETAIL';
    }

    const isValid = Object.keys(this.errors).length === 0;
    if (!isValid) {
      this.messageService.add({ severity: 'error', summary: this.translate.instant('MESSAGES.VALIDATION_ERROR'), detail: this.translate.instant('MESSAGES.CHECK_FORM_ERRORS') });
    }
    return isValid;
  }
}
