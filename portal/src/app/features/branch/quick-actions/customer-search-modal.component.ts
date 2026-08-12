import { Component, EventEmitter, Input, Output, inject, ChangeDetectorRef, ChangeDetectionStrategy, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, debounceTime, distinctUntilChanged, switchMap } from 'rxjs/operators';
import { TranslateModule } from '@ngx-translate/core';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { ModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';

@Component({
  selector: 'app-customer-search-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalShellComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './customer-search-modal.component.html',
})
export class CustomerSearchModalComponent implements OnInit, OnDestroy {
  @Input()  visible = false;
  @Input()  bankId = '';
  @Input()  branchId = '';
  /** If true, emits selected customer instead of navigating */
  @Input()  emitOnly = false;
  @Output() visibleChange = new EventEmitter<boolean>();
  @Output() customerSelected = new EventEmitter<any>();

  private http   = inject(HttpClient);
  private router = inject(Router);
  private cdr    = inject(ChangeDetectorRef);
  private globalSettings = inject(GlobalSettingsService);
  private destroy$ = new Subject<void>();
  private search$  = new Subject<string>();

  query      = '';
  results: any[] = [];
  isSearching = false;

  ngOnInit() {
    this.search$.pipe(
      debounceTime(300),
      distinctUntilChanged(),
      takeUntil(this.destroy$),
      switchMap((q) => {
        if (!q || q.length < 2) { this.results = []; this.isSearching = false; this.cdr.detectChanges(); return []; }
        this.isSearching = true;
        this.cdr.detectChanges();
        const limit = this.globalSettings.getSearchSuggestionsLimit();
        return this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/customers?search=${encodeURIComponent(q)}&limit=${limit}`);
      })
    ).subscribe({
      next: (res) => { this.results = res?.data ?? res ?? []; this.isSearching = false; this.cdr.detectChanges(); },
      error: () => { this.isSearching = false; this.cdr.detectChanges(); }
    });
  }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  onQueryChange(q: string) { this.search$.next(q); }

  select(customer: any) {
    if (this.emitOnly) {
      this.customerSelected.emit(customer);
      this.close();
      return;
    }
    this.close();
    this.router.navigate(['/branch', 'customers', customer.id]);
  }

  close() {
    this.query   = '';
    this.results = [];
    this.visible = false;
    this.visibleChange.emit(false);
  }
}
