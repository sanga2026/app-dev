import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { MoneyUpDirective } from '../../../directives/money-up.directive';

export interface FollowUpRow {
  accountId: string;
  accountNumber: string;
  accountType: string;
  customerId: string | null;
  customerName: string;
  date: string;
  days: number;
  amount: number;
}

export interface FollowUps {
  asOf: string;
  maturing: { count: number; amount: number; rows: FollowUpRow[] };
  overdueLoans: { count: number; amount: number; rows: FollowUpRow[] };
  kycPending: number;
}

/**
 * "Today's follow-ups" on the branch home: who the branch should call today.
 * Three columns — deposits maturing in the next 7 days, loans past their due
 * date, and customers whose KYC is waiting. Each row opens the account; each
 * heading opens the full list.
 *
 * One server call when the home page opens (GET /dashboard/follow-ups).
 * The parent shows this card only to branch users who can see the dashboard.
 */
@Component({
  selector: 'app-follow-ups',
  standalone: true,
  imports: [CommonModule, RouterLink, TranslateModule, MoneyUpDirective],
  templateUrl: './follow-ups.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FollowUpsComponent implements OnInit {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);

  data: FollowUps | null = null;
  loading = true;
  failed = false;

  ngOnInit(): void { this.load(); }

  load(): void {
    this.loading = true; this.failed = false; this.cdr.markForCheck();
    this.http.get<FollowUps>('/dashboard/follow-ups').subscribe({
      next: (d) => { this.data = d; this.loading = false; this.cdr.markForCheck(); },
      error: () => { this.loading = false; this.failed = true; this.cdr.markForCheck(); },
    });
  }

  /** Nothing to follow up anywhere: the card says so in one line. */
  get allClear(): boolean {
    const d = this.data;
    return !!d && !d.maturing.count && !d.overdueLoans.count && !d.kycPending;
  }
}
