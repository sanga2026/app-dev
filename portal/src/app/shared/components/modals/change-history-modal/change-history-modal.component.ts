import { Component, Input, Output, EventEmitter, OnChanges, SimpleChanges, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';

import { ModalShellComponent } from '../../ui/modal-shell/modal-shell.component';
import { AuditTrailComponent } from '../../ui/audit-trail/audit-trail.component';
import { RecordCountComponent } from '../../ui/record-count/record-count.component';
import { LoadingSkeletonComponent } from '../../ui/loading-skeleton/loading-skeleton.component';
import { EmptyStateComponent } from '../../ui/empty-state/empty-state.component';
import { InfiniteScrollDirective } from '../../../directives/infinite-scroll.directive';

interface ChangeLogEntry {
  id: string;
  createdAt: string;
  changes: Record<string, { old: unknown; new: unknown }>;
  creator: any;
}

/**
 * One reusable "Change History" modal for every detail page — bank, branch,
 * and any future entity wired into EntityChangeLogService (see that
 * service's own doc comment for the backend shape this reads). Each caller
 * supplies its own already-scoped `apiUrl` (e.g.
 * `/banks/${bankId}/change-log` or
 * `/banks/${bankId}/branches/${branchId}/change-log`) — this component never
 * builds a URL itself, so tenant isolation across banks/branches is
 * guaranteed the exact same way every other endpoint in this app already
 * enforces it (the backend controller route's own bankId/branchId scoping),
 * not by anything this modal does.
 *
 * Field labels are resource-specific (a bank's `hqPhone` vs a branch's
 * `vaultCashLimit`), so this stays a dumb, resource-agnostic renderer: the
 * caller passes an already-translated `fieldLabels` map for the fields it
 * cares about; anything not in that map falls back to a humanized version
 * of the raw camelCase key so a newly-tracked field never renders blank.
 */
@Component({
  selector: 'app-change-history-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalShellComponent, AuditTrailComponent, RecordCountComponent, LoadingSkeletonComponent, EmptyStateComponent, InfiniteScrollDirective],
  templateUrl: './change-history-modal.component.html',
})
export class ChangeHistoryModalComponent implements OnChanges {
  @Input() visible = false;
  @Output() visibleChange = new EventEmitter<boolean>();

  /** Full relative API path for this entity's own change-log endpoint —
   * see this class's own doc comment. */
  @Input() apiUrl!: string;
  /** Shown in the modal's header subtitle, e.g. the bank/branch's own name. */
  @Input() entityLabel = '';
  /** Already-translated field-key → label map — see this class's own doc
   * comment on why this stays caller-supplied instead of hardcoded here. */
  @Input() fieldLabels: Record<string, string> = {};

  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();

  logs: ChangeLogEntry[] = [];
  total = 0;
  loading = false;
  hasMore = false;
  private readonly pageSize = 20;

  filterDateFrom = '';
  filterDateTo = '';

  readonly objectKeys = Object.keys;

  ngOnChanges(changes: SimpleChanges) {
    if (changes['visible'] && this.visible) {
      this.filterDateFrom = '';
      this.filterDateTo = '';
      this.load(0);
    }
  }

  close() {
    this.visible = false;
    this.visibleChange.emit(false);
  }

  hasActiveFilters(): boolean {
    return !!(this.filterDateFrom || this.filterDateTo);
  }

  onFilterChange() {
    this.load(0);
  }

  clearFilters() {
    this.filterDateFrom = '';
    this.filterDateTo = '';
    this.load(0);
  }

  refresh() {
    this.load(0);
  }

  loadMore() {
    if (this.loading || !this.hasMore) return;
    this.load(this.logs.length);
  }

  private load(offset: number) {
    if (!this.apiUrl) return;
    this.loading = true;
    let params = new HttpParams().set('limit', this.pageSize).set('offset', offset);
    if (this.filterDateFrom) params = params.set('dateFrom', new Date(this.filterDateFrom + 'T00:00:00').toISOString());
    if (this.filterDateTo) params = params.set('dateTo', new Date(this.filterDateTo + 'T23:59:59.999').toISOString());

    this.http.get<any>(this.apiUrl, { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const data: ChangeLogEntry[] = r.data ?? [];
          this.logs = offset === 0 ? data : [...this.logs, ...data];
          this.total = r.total ?? this.logs.length;
          this.hasMore = this.logs.length < this.total;
          this.cdr.detectChanges();
        },
        error: () => {
          if (offset === 0) { this.logs = []; this.total = 0; this.hasMore = false; }
          this.cdr.detectChanges();
        },
      });
  }

  changeFieldLabel(field: string): string {
    return this.fieldLabels[field] || field.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
  }
}
