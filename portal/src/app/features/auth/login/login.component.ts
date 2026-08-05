import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import { AuthService } from '../auth.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TranslateModule, ToastModule],
  templateUrl: './login.component.html',
  styleUrl: './login.component.scss',
})
export class LoginComponent {
  private authService    = inject(AuthService);
  private router         = inject(Router);
  private http           = inject(HttpClient);
  private messageService = inject(MessageService);
  private translate      = inject(TranslateService);

  public showPassword               = false;
  public isProcessing               = false;

  // Set from the backend's `remainingAttempts` field on a failed login (see
  // AuthService.login()'s registerFailedLogin() on the API side) — shown
  // inline under the password field rather than folded into the toast
  // message, so it stays visible while the user tries again instead of
  // disappearing with the toast. Cleared at the start of every new attempt.
  public remainingAttempts: number | null = null;

  public loginData = { identifier: '', password: '' };

  // Who can use this portal — shown on left panel and bottom of form
  public roles = [
    { name: 'Super Admin',     desc: 'Platform management',    icon: 'pi-shield',          iconBg: 'bg-indigo-500/80'  },
    { name: 'Bank Admin',      desc: 'Bank-level operations',  icon: 'pi-building-columns', iconBg: 'bg-blue-500/80'    },
    { name: 'Branch Manager',  desc: 'Branch oversight',       icon: 'pi-sitemap',         iconBg: 'bg-sky-500/80'     },
    { name: 'Branch Staff',    desc: 'Daily transactions',     icon: 'pi-users',           iconBg: 'bg-cyan-500/80'    },
    { name: 'Customer',        desc: 'Account & loans',        icon: 'pi-id-card',         iconBg: 'bg-teal-500/80'    },
    { name: 'Custom Roles',    desc: 'Bank-defined access',    icon: 'pi-lock',            iconBg: 'bg-purple-500/80'  },
  ];

  public onLogin(): void {
    this.remainingAttempts = null;
    const rawIdentifier = this.loginData.identifier.trim();
    const rawPassword   = this.loginData.password;

    // Basic presence check — identifier can be email, username, staffId, or customer number
    if (!rawIdentifier || !rawPassword) {
      this.showToast('warn', 'Missing Fields', 'Please enter your User ID and password.');
      return;
    }

    if (rawIdentifier.length < 3) {
      this.showToast('error', 'Invalid User ID', 'User ID must be at least 3 characters.');
      return;
    }

    if (rawPassword.length < 6) {
      this.showToast('error', 'Invalid Password', 'Password must be at least 6 characters.');
      return;
    }

    this.isProcessing = true;

    this.authService.login(rawIdentifier, rawPassword).subscribe({
      next: (response) => {
        this.authService.setSession(response.access_token, response.user, response.refresh_token);
        const name = (response.user as any).fullName ?? (response.user as any).firstName ?? 'there';
        this.showToast('success', 'Access Granted', `Welcome back, ${name}!`);
        setTimeout(() => {
          this.isProcessing = false;
          const destination = (response.user as any).mustChangePassword
            ? '/change-password'
            : this.authService.resolvePostLoginRoute();
          this.router.navigate([destination]);
        }, 900);
      },
      error: (err) => {
        this.isProcessing = false;
        const backendMsg = err.error?.message || 'Authentication failed. Please check your credentials.';
        this.showToast('error', 'Login Failed', backendMsg);
        this.remainingAttempts = typeof err.error?.remainingAttempts === 'number' ? err.error.remainingAttempts : null;
      },
    });
  }

  /**
   * Helper: Toast Centralization
   */
  private showToast(severity: string, summary: string, detail: string): void {
    this.messageService.add({ severity, summary, detail });
  }
}