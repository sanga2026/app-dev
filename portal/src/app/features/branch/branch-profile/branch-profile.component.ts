import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject, forkJoin } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';

import { AuthService } from '../../auth/auth.service';
import { BankGeneralComponent } from '../../admin/banks/bank-detail/tabs/bank-general/bank-general.component';
import { BranchGeneralComponent } from '../../admin/banks/branch-detail/tabs/branch-general/branch-general.component';

/**
 * BRANCH-LEVEL WORKPLACE PROFILE — the Branch Manager's/Branch Staff's own
 * "who am I working for" page, one sidebar item reachable without ever
 * touching the platform admin's Banks list (which they have no nav item
 * for at all). Composed entirely from the two existing, already-permission-
 * gated tab components rather than a new read/edit form — the exact same
 * "thin wrapper reuses the real component" pattern BranchSubscriptionComponent
 * already established for billing:
 *
 *  - BankGeneralComponent's own Edit button is gated on `banks:update`,
 *    which every branch-scoped role (Branch Manager AND Staff) holds as
 *    READ_ONLY — so the bank section renders correctly read-only for both
 *    tiers with zero extra logic here.
 *  - BranchGeneralComponent's own Edit button is gated on `branches:update`,
 *    which Branch Manager holds true and Staff holds false (05-system-roles
 *    seed) — giving exactly the "manager can edit their branch, staff can
 *    only view" split the feature asked for, again with zero extra logic.
 *
 * Both bankId/branchId come from the caller's own JWT profile, never a
 * route param — this is always "MY bank and branch", the same convention
 * every other branch self-service shortcut (billing, dashboard) already
 * uses.
 */
@Component({
  selector: 'app-branch-profile',
  standalone: true,
  imports: [CommonModule, TranslateModule, BankGeneralComponent, BranchGeneralComponent],
  templateUrl: './branch-profile.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BranchProfileComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private messageService = inject(MessageService);
  private translate = inject(TranslateService);
  private authService = inject(AuthService);
  private destroy$ = new Subject<void>();

  public readonly bankId = this.authService.getUserProfile()?.bankId ?? '';
  public readonly branchId = this.authService.getUserProfile()?.branchId ?? '';

  public bank: any = null;
  public branch: any = null;
  public isLoading = true;

  ngOnInit() {
    this.load();
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  load() {
    if (!this.bankId || !this.branchId) {
      this.isLoading = false;
      return;
    }
    this.isLoading = true;
    forkJoin({
      bank: this.http.get<any>(`/banks/${this.bankId}`),
      branch: this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}`),
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: ({ bank, branch }) => {
          this.bank = bank.data ?? bank;
          this.branch = branch.data ?? branch;
        },
        error: (err) => {
          this.messageService.add({
            severity: 'error',
            summary: this.translate.instant('COMMON.ERROR'),
            detail: err?.error?.message || this.translate.instant('BRANCH_PROFILE_PAGE.LOAD_FAILED'),
          });
        },
      });
  }

  refetchBank() {
    if (!this.bankId) return;
    this.http.get<any>(`/banks/${this.bankId}`).pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => { this.bank = res.data ?? res; this.cdr.markForCheck(); },
    });
  }

  refetchBranch() {
    if (!this.bankId || !this.branchId) return;
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}`).pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => { this.branch = res.data ?? res; this.cdr.markForCheck(); },
    });
  }
}
