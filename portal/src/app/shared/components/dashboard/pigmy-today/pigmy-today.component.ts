import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, Input, OnChanges, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { debounceTime } from 'rxjs';
import { RealtimeService } from '../../../../core/services/realtime.service';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { MoneyUpDirective } from '../../../directives/money-up.directive';

interface PigmyAgent { userId: string; name: string | null; count: number; amount: number }
/** Every collector of the branch, with or without collections today. */
interface PigmyTeamMember {
  userId: string; name: string | null; customers: number; visited: number;
  todayCount: number; todayAmount: number; monthAmount: number;
}
interface PigmySummary {
  date: string;
  branch: { count: number; amount: number; accounts: number; myAccounts: number; pending?: number; monthAmount?: number };
  agents: PigmyAgent[];
  team?: PigmyTeamMember[];
}

/**
 * "Pigmy collections today" on the branch home: what the agents collected
 * door to door with the Pigmy Collect app, in total and per agent. Every
 * collection is already a normal deposit on the member's pigmy account
 * (and in the ledger under Pigmy Deposit); this card only sums them.
 *
 * One call when the home page opens (GET /banks/:bankId/pigmy/summary), and
 * again whenever a deposit lands in this branch (live event), so an agent's
 * collection in the field shows here within a second.
 * Hidden when the branch has no pigmy accounts.
 */
@Component({
  selector: 'app-pigmy-today',
  standalone: true,
  imports: [CommonModule, TranslateModule, MoneyUpDirective],
  templateUrl: './pigmy-today.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PigmyTodayComponent implements OnChanges, OnInit {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private realtime = inject(RealtimeService);
  private destroyRef = inject(DestroyRef);

  @Input() bankId = '';
  @Input() branchId = '';

  data: PigmySummary | null = null;
  loading = false;

  ngOnChanges(): void { this.load(); }

  ngOnInit(): void {
    this.realtime.onResource(['transactions', 'collections'])
      .pipe(debounceTime(400), takeUntilDestroyed(this.destroyRef))
      .subscribe((e) => { if (!e.branchId || e.branchId === this.branchId) this.load(); });
  }

  load(): void {
    if (!this.bankId || !this.branchId) return;
    this.loading = true; this.cdr.markForCheck();
    this.http.get<{ data: PigmySummary }>(`/banks/${this.bankId}/pigmy/summary`, { params: { branchId: this.branchId } }).subscribe({
      next: (r) => { this.data = r.data; this.loading = false; this.cdr.markForCheck(); },
      // A failed load hides the card; the rest of the home page carries on.
      error: () => { this.data = null; this.loading = false; this.cdr.markForCheck(); },
    });
  }

  /** Share of an agent's customers visited today, for the bar. */
  visitedPct(t: PigmyTeamMember): number { return t.customers ? Math.min(100, Math.round((t.visited / t.customers) * 100)) : 0; }
  initials(n: string | null): string { return (n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join(''); }
  trackAgent = (_: number, a: PigmyAgent) => a.userId;
  trackTeam = (_: number, t: PigmyTeamMember) => t.userId;
}
