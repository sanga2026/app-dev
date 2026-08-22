import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import { AppValidators } from '../../../core/utils/app-validators.util';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';

/**
 * Public, unauthenticated — reached via the one-time link
 * UsersService.deliverNewAccountCredentials() emails/texts to a brand-new
 * account (see that method's doc comment). The token itself is the proof
 * of identity; there's no session, so this calls the API directly with a
 * plain HttpClient rather than AuthService's authenticated methods.
 * Modeled on change-password.component.ts minus the currentPassword field
 * (nothing to verify against here).
 */
@Component({
  selector: 'app-set-password',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TranslateModule, ToastModule, ButtonComponent],
  templateUrl: './set-password.component.html',
})
export class SetPasswordComponent {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private http = inject(HttpClient);
  private messageService = inject(MessageService);
  private translate = inject(TranslateService);

  private readonly token = this.route.snapshot.queryParamMap.get('token') ?? '';

  // No token at all in the URL — never worth showing the form, same
  // "distinct error state, not a form validation error" treatment as an
  // expired/already-used token the API rejects.
  public linkInvalid = !this.token;

  public showNewPassword = false;
  public showConfirmPassword = false;
  public isSaving = false;

  public form = { newPassword: '', confirmPassword: '' };
  public errors: Record<string, string> = {};

  public onSubmit(): void {
    if (!this.validate()) return;
    this.isSaving = true;

    this.http.post('/auth/set-initial-password', {
      token: this.token,
      newPassword: this.form.newPassword,
    }).subscribe({
      next: () => {
        this.isSaving = false;
        this.messageService.add({
          severity: 'success',
          summary: this.translate.instant('SET_PASSWORD.SUCCESS_TITLE'),
          detail: this.translate.instant('SET_PASSWORD.SUCCESS_DETAIL'),
        });
        setTimeout(() => this.router.navigate(['/login']), 900);
      },
      error: (err) => {
        this.isSaving = false;
        this.form = { newPassword: '', confirmPassword: '' };
        // A stale/already-used/expired token is a distinct, non-retryable
        // state — swap to the "ask your admin" panel instead of leaving a
        // blank form the user would just resubmit into the same error.
        if (err.status === 400) {
          this.linkInvalid = true;
        } else {
          this.messageService.add({
            severity: 'error',
            summary: this.translate.instant('MESSAGES.ERROR_TITLE'),
            detail: err.error?.message || this.translate.instant('MESSAGES.CHECK_FORM_ERRORS'),
          });
        }
      },
    });
  }

  private validate(): boolean {
    this.errors = {};

    if (!AppValidators.isStrongPassword(this.form.newPassword)) {
      this.errors['newPassword'] = 'MESSAGES.WEAK_PASSWORD_DETAIL';
    }
    if (this.form.newPassword !== this.form.confirmPassword) {
      this.errors['confirmPassword'] = 'MESSAGES.PWD_MISMATCH_DETAIL';
    }

    const isValid = Object.keys(this.errors).length === 0;
    if (!isValid) {
      this.messageService.add({
        severity: 'error',
        summary: this.translate.instant('MESSAGES.VALIDATION_ERROR'),
        detail: this.translate.instant('MESSAGES.CHECK_FORM_ERRORS'),
      });
    }
    return isValid;
  }
}
