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
import { AppInstallService } from '../../../core/services/app-install.service';
import { OfflineService } from '../../../core/offline/offline.service';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';

const APPROVAL_POLL_INTERVAL_MS = 1500;

/** Societies running on the platform, and those still being brought up.
  * Operator-owned counts, safe to show pre-login. Static by design — see
  * the note on `highlights` for why these are not fetched. */
const PLATFORM_LIVE = 12;
const PLATFORM_ONBOARDING = 4;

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
  readonly appInstall    = inject(AppInstallService);
  /** No connection + a valid offline pass → offer the Offline counter. */
  readonly offline       = inject(OfflineService);

  private readonly destroy$ = new Subject<void>();

  constructor() { this.startHighlights(); }

  installApp(): void {
    void this.appInstall.install();
  }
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

  /**
   * The roles shown on the login card.
   *
   * The platform tier is deliberately absent. This list renders before
   * anyone signs in, and naming a tier above bank administrator on an
   * unauthenticated page is free reconnaissance — it tells a stranger
   * both that the role exists and what it is called. These are the roles
   * a society's own people might actually hold.
   */
  /**
   * What this system is, one claim at a time.
   *
   * NOTHING HERE MAY BE TENANT DATA. This panel renders before any
   * credential is entered, so a figure drawn from a society's books would
   * publish that society's position to anyone who loads the page. Every
   * `stat` below is either a property of the software itself or a
   * platform-level count that belongs to the operator.
   *
   * The platform counts are static on purpose — serving them live would
   * mean exposing an unauthenticated endpoint that reports tenant numbers,
   * which is a real public surface to add for a decorative panel. Update
   * them here.
   */
  public highlights = [
    { icon: 'pi-book',     title: 'A real general ledger',
      desc: 'Double-entry books that balance to the paisa, with day book, trial balance, schedules and period close.',
      stat: 'Double-entry', statLabel: 'balanced to the paisa' },
    { icon: 'pi-wallet',   title: 'Every product a society runs',
      desc: 'Share capital, savings, fixed, recurring and pigmy deposits, and loans from application through settlement.',
      stat: 'Savings · Loans · Shares', statLabel: 'on one core' },
    { icon: 'pi-shield',   title: 'Segregation of duties',
      desc: 'Maker-checker on every sensitive action. Nobody approves their own work, and every change is on the record.',
      stat: 'Every action', statLabel: 'audit-logged' },
    { icon: 'pi-sitemap',  title: 'Built for many societies',
      desc: 'Every society is isolated at the database itself, not merely filtered in the application layer.',
      stat: PLATFORM_LIVE + ' live', statLabel: PLATFORM_ONBOARDING + ' more onboarding' },
    { icon: 'pi-language', title: 'In the language they work in',
      desc: 'Every heading, label and ledger head carries its own translation. English or Kannada, one click apart.',
      stat: 'ಕನ್ನಡ', statLabel: 'first-class, not an afterthought' },
  ];

  public highlightIndex = 0;
  private highlightHandle: ReturnType<typeof setInterval> | null = null;

  /**
   * Rotate the spotlight, unless the viewer has asked the OS for less
   * motion — in which case the first card simply stays put. Started from
   * the field initializer's sibling constructor below rather than
   * ngOnInit, because this component has no ngOnInit of its own.
   */
  private startHighlights(): void {
    const still = typeof matchMedia === 'function'
      && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (still) return;
    this.highlightHandle = setInterval(() => {
      this.highlightIndex = (this.highlightIndex + 1) % this.highlights.length;
      this.cdr.detectChanges();
    }, 5000);
  }

  public showHighlight(i: number): void {
    this.highlightIndex = i;
    // A deliberate choice stops the carousel: having it yank away from what
    // the reader just picked is the classic carousel annoyance.
    if (this.highlightHandle) { clearInterval(this.highlightHandle); this.highlightHandle = null; }
    this.cdr.detectChanges();
  }

  public roles = [
    { name: 'Bank Admin',      desc: 'Bank-level operations',  icon: 'pi-building-columns', iconBg: 'bg-white/15'    },
    { name: 'Branch Manager',  desc: 'Branch oversight',       icon: 'pi-sitemap',         iconBg: 'bg-white/15'     },
    { name: 'Branch Staff',    desc: 'Daily transactions',     icon: 'pi-users',           iconBg: 'bg-white/15'    },
    { name: 'Customer',        desc: 'Account & loans',        icon: 'pi-id-card',         iconBg: 'bg-white/15'    },
    { name: 'Custom Roles',    desc: 'Bank-defined access',    icon: 'pi-lock',            iconBg: 'bg-white/15    '  },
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

  /** Signed in on this PC before the outage, with a valid offline pass. */
  canContinueOffline(): boolean {
    return !!this.authService.getUserProfile() && this.authService.holdsOfflinePass();
  }

  continueOffline(): void {
    this.router.navigate([this.authService.resolvePostLoginRoute()]);
  }

  private completeSuccessfulLogin(accessToken: string, refreshToken: string, user: any): void {
    this.authService.setSession(accessToken, user, refreshToken);
    // Save the offline pass + member list now, and send anything this
    // person took offline while signed out.
    void this.offline.refreshCopies().then(() => this.offline.syncNow());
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
    if (this.highlightHandle) clearInterval(this.highlightHandle);
  }

  /**
   * Helper: Toast Centralization
   */
  private showToast(severity: string, summary: string, detail: string): void {
    this.messageService.add({ severity, summary, detail });
  }
}