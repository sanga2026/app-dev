import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { Subject, takeUntil } from 'rxjs';
import { AuthService } from '../../../features/auth/auth.service';
import { LoginApprovalRequestEvent } from '../../../core/services/realtime.service';
import { ButtonComponent } from '../ui/button/button.component';

type Outcome = 'approved' | 'declined' | null;

/**
 * "Is this you signing in from a new device?" — pops up on every already-
 * signed-in tab/device the instant AuthService.login() gates a fresh
 * credentials-based attempt on approval (see AuthService.beginPendingLogin()
 * on the API side). Mounted once in MainLayoutComponent so it can surface
 * over whatever page the user happens to be on, same as the chat widget.
 */
@Component({
  selector: 'app-login-approval-modal',
  standalone: true,
  imports: [CommonModule, TranslateModule, ButtonComponent],
  templateUrl: './login-approval-modal.component.html',
})
export class LoginApprovalModalComponent implements OnInit, OnDestroy {
  private readonly authService = inject(AuthService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroy$ = new Subject<void>();
  private countdownHandle: ReturnType<typeof setInterval> | null = null;

  public request: LoginApprovalRequestEvent | null = null;
  public secondsLeft = 0;
  public responding = false;
  public outcome: Outcome = null;

  ngOnInit(): void {
    this.authService.onLoginApprovalRequest()
      .pipe(takeUntil(this.destroy$))
      .subscribe((event) => {
        this.showRequest(event);
        // Socket.IO delivery lands outside Angular's normal change-detection
        // cadence often enough (bursts of unrelated async work nearby) that
        // relying on it alone left this modal invisible despite `request`
        // being set correctly — force the render explicitly.
        this.cdr.detectChanges();
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    this.clearCountdown();
  }

  private showRequest(event: LoginApprovalRequestEvent): void {
    this.request = event;
    this.outcome = null;
    this.responding = false;
    this.secondsLeft = event.expiresInSeconds;

    this.clearCountdown();
    this.countdownHandle = setInterval(() => {
      this.secondsLeft = Math.max(0, this.secondsLeft - 1);
      if (this.secondsLeft === 0) {
        // Server-side timeout already declines it on its own — just stop
        // showing a modal for a request that's no longer actionable.
        this.dismiss();
      } else {
        // Same change-detection gap as ngOnInit's subscribe below — a plain
        // setInterval tick doesn't reliably repaint the countdown text on
        // its own in this app.
        this.cdr.detectChanges();
      }
    }, 1000);
  }

  public respond(approve: boolean): void {
    if (!this.request || this.responding) return;
    this.responding = true;

    this.authService.respondToPendingLogin(this.request.pendingId, approve)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          this.responding = false;
          this.outcome = approve ? 'approved' : 'declined';
          this.clearCountdown();
          this.cdr.detectChanges();
          setTimeout(() => this.dismiss(), 2200);
        },
        error: () => {
          // Most likely it already timed out server-side — nothing useful
          // to retry, just clear it.
          this.responding = false;
          this.dismiss();
        },
      });
  }

  private dismiss(): void {
    this.clearCountdown();
    this.request = null;
    this.outcome = null;
    // Covers both callers: the setTimeout after an outcome and the
    // countdown-hits-zero auto-dismiss above — neither is reliably picked
    // up by automatic change detection in this app (same root cause noted
    // on the subscribe in ngOnInit).
    this.cdr.detectChanges();
  }

  private clearCountdown(): void {
    if (this.countdownHandle) {
      clearInterval(this.countdownHandle);
      this.countdownHandle = null;
    }
  }
}
