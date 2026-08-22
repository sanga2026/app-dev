import { ChangeDetectorRef, Component, inject, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import { Subject, interval, takeUntil, switchMap, startWith } from 'rxjs';
import { AuthService, PendingLoginResponse } from '../auth.service';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';

const APPROVAL_POLL_INTERVAL_MS = 1500;

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TranslateModule, ToastModule, ButtonComponent],
  templateUrl: './login.component.html',
  styleUrl: './login.component.scss',
})
export class LoginComponent implements OnDestroy {
  private authService    = inject(AuthService);
  private router         = inject(Router);
  private http           = inject(HttpClient);
  private messageService = inject(MessageService);
  private translate      = inject(TranslateService);
  private cdr            = inject(ChangeDetectorRef);

  private readonly destroy$ = new Subject<void>();
  private readonly stopPolling$ = new Subject<void>();
  private countdownHandle: ReturnType<typeof setInterval> | null = null;

  public showPassword               = false;
  public isProcessing               = false;

  // Set while this login is waiting on approval from the user's other
  // already-signed-in device — the animated "waiting" state replaces the
  // credentials form until it resolves (approved/declined/timed out) or
  // the user cancels and starts over.
  public pendingApproval: PendingLoginResponse | null = null;
  public pendingSecondsLeft = 0;
  public pendingOutcome: 'declined' | 'timeout' | null = null;

  // Set from the backend's `remainingAttempts` field on a failed login (see
  // AuthService.login()'s registerFailedLogin() on the API side) — shown
  // inline under the password field rather than folded into the toast
  // message, so it stays visible while the user tries again instead of
  // disappearing with the toast. Cleared at the start of every new attempt.
  public remainingAttempts: number | null = null;

  public loginData = { identifier: '', password: '' };

  // Who can use this portal — shown on left panel and bottom of form
  public roles = [
    { name: 'Platform Owner',     desc: 'Platform management',    icon: 'pi-shield',          iconBg: 'bg-indigo-500/80'  },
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
        if (!response.success) {
          // Credentials were valid, but another device is already signed
          // in as this user — wait for it to approve/decline instead of
          // handing out tokens unilaterally.
          this.isProcessing = false;
          this.beginWaitingForApproval(response);
          this.cdr.detectChanges();
          return;
        }
        this.completeSuccessfulLogin(response.access_token, response.refresh_token, response.user);
      },
      error: (err) => {
        this.isProcessing = false;
        const backendMsg = err.error?.message || 'Authentication failed. Please check your credentials.';
        this.showToast('error', 'Login Failed', backendMsg);
        this.remainingAttempts = typeof err.error?.remainingAttempts === 'number' ? err.error.remainingAttempts : null;
        this.cdr.detectChanges();
      },
    });
  }

  private completeSuccessfulLogin(accessToken: string, refreshToken: string, user: any): void {
    this.authService.setSession(accessToken, user, refreshToken);
    const name = user.fullName ?? user.firstName ?? 'there';
    this.showToast('success', 'Access Granted', `Welcome back, ${name}!`);
    setTimeout(() => {
      this.isProcessing = false;
      const destination = user.mustChangePassword
        ? '/change-password'
        : this.authService.resolvePostLoginRoute();
      this.router.navigate([destination]);
    }, 900);
  }

  private beginWaitingForApproval(response: PendingLoginResponse): void {
    this.pendingApproval = response;
    this.pendingOutcome = null;
    this.pendingSecondsLeft = response.expiresInSeconds;

    this.countdownHandle = setInterval(() => {
      this.pendingSecondsLeft = Math.max(0, this.pendingSecondsLeft - 1);
      this.cdr.detectChanges();
    }, 1000);

    interval(APPROVAL_POLL_INTERVAL_MS)
      .pipe(
        startWith(0),
        switchMap(() => this.authService.getPendingLoginStatus(response.pendingId)),
        takeUntil(this.stopPolling$),
        takeUntil(this.destroy$),
      )
      .subscribe({
        next: (result) => {
          if (result.status === 'approved') {
            this.stopWaitingForApproval();
            this.completeSuccessfulLogin(result.access_token, result.refresh_token, result.user);
          } else if (result.status === 'declined' || result.status === 'timeout') {
            this.stopWaitingForApproval();
            this.pendingOutcome = result.status;
            this.cdr.detectChanges();
          }
          // 'pending' — keep polling.
        },
        error: () => {
          // Request expired/vanished server-side (e.g. after the cleanup
          // sweep) — treat the same as an explicit timeout.
          this.stopWaitingForApproval();
          this.pendingOutcome = 'timeout';
          this.cdr.detectChanges();
        },
      });
  }

  /** User gave up waiting — purely local, the pending request itself just
   * expires server-side on its own after the timeout regardless. */
  public cancelWaitingForApproval(): void {
    this.stopWaitingForApproval();
    this.pendingApproval = null;
    this.pendingOutcome = null;
    this.cdr.detectChanges();
  }

  /** After a decline/timeout — dismiss the outcome message and return to a fresh form. */
  public backToLoginForm(): void {
    this.pendingApproval = null;
    this.pendingOutcome = null;
    this.cdr.detectChanges();
  }

  private stopWaitingForApproval(): void {
    this.stopPolling$.next();
    if (this.countdownHandle) {
      clearInterval(this.countdownHandle);
      this.countdownHandle = null;
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    if (this.countdownHandle) clearInterval(this.countdownHandle);
  }

  /**
   * Helper: Toast Centralization
   */
  private showToast(severity: string, summary: string, detail: string): void {
    this.messageService.add({ severity, summary, detail });
  }
}