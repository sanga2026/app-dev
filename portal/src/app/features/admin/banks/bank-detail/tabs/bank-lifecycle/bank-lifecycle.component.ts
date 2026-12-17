import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { finalize } from 'rxjs/operators';
import { LoadingSkeletonComponent } from '../../../../../../shared/components/ui/loading-skeleton/loading-skeleton.component';

interface LifecycleEvent {
  id: string;
  branchId: string | null;
  branchName: string | null;
  action: string;
  reasonCode: string | null;
  note: string | null;
  actorName: string | null;
  details: Record<string, any> | null;
  createdAt: string;
}

/** A bank's life history: onboarded, deployed, suspended (and why), moved between cloud and office server, licences. */
@Component({
  selector: 'app-bank-lifecycle',
  standalone: true,
  imports: [CommonModule, TranslateModule, LoadingSkeletonComponent],
  templateUrl: './bank-lifecycle.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BankLifecycleComponent implements OnChanges {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);

  @Input({ required: true }) bankId!: string;

  events: LifecycleEvent[] = [];
  total = 0;
  loading = false;
  failed = false;
  private readonly pageSize = 50;

  ngOnChanges() {
    this.events = [];
    this.load();
  }

  load(more = false) {
    if (!this.bankId) return;
    this.loading = true;
    this.failed = false;
    const offset = more ? this.events.length : 0;
    this.http.get<any>(`/banks/${this.bankId}/lifecycle`, { params: { limit: this.pageSize, offset } })
      .pipe(finalize(() => { this.loading = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          const rows: LifecycleEvent[] = res?.data ?? [];
          this.events = more ? [...this.events, ...rows] : rows;
          this.total = res?.meta?.total ?? res?.total ?? this.events.length;
        },
        error: () => { this.failed = true; },
      });
  }

  tone(action: string): string {
    if (action.includes('SUSPENDED') || action === 'UNDEPLOYED') return 'badge-red';
    if (action.includes('DEPLOYED') || action.includes('REACTIVATED')) return 'badge-green';
    if (action === 'HOSTING_CHANGED' || action === 'LICENCE_ISSUED') return 'badge-blue';
    return 'badge-gray';
  }

  icon(action: string): string {
    switch (action) {
      case 'ONBOARDED': return 'pi-plus-circle';
      case 'DEPLOYED': case 'BRANCH_DEPLOYED': return 'pi-rocket';
      case 'UNDEPLOYED': return 'pi-pause-circle';
      case 'SUSPENDED': case 'BRANCH_SUSPENDED': return 'pi-ban';
      case 'REACTIVATED': case 'BRANCH_REACTIVATED': return 'pi-play';
      case 'HOSTING_CHANGED': return 'pi-arrow-right-arrow-left';
      case 'LICENCE_ISSUED': return 'pi-key';
      default: return 'pi-circle';
    }
  }

  /** Short extra line: where a move went, licence id, automatic suspension. */
  detailKey(e: LifecycleEvent): { key: string; params: Record<string, any> } | null {
    const d = e.details ?? {};
    if (e.action === 'HOSTING_CHANGED' && d['to']) return { key: 'LIFECYCLE.DETAIL.MOVED_' + d['to'], params: {} };
    if (e.action === 'LICENCE_ISSUED' && d['licenceId']) return { key: 'LIFECYCLE.DETAIL.LICENCE', params: { id: d['licenceId'], until: d['validUntil'] ?? '' } };
    if (d['automatic']) return { key: 'LIFECYCLE.DETAIL.AUTOMATIC', params: {} };
    if (e.action === 'ONBOARDED' && d['hostingModel']) return { key: 'LIFECYCLE.DETAIL.ONBOARDED_' + d['hostingModel'], params: {} };
    return null;
  }
}
