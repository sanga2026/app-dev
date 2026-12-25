import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, EventEmitter, Input, OnChanges, OnDestroy, Output, ViewChild, inject, HostListener } from '@angular/core';
import { accountTypeLabel } from '../../constants/account-type-options.constant';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subject, forkJoin, of } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, filter, map, switchMap, takeUntil, tap } from 'rxjs/operators';
import { AuthService } from '../../../features/auth/auth.service';

/** One line in the result list: a customer or an account. */
export interface QuickSearchHit {
  kind: 'customer' | 'account';
  id: string;
  title: string;
  subtitle: string;
  link: string[];
}

/**
 * Quick search (Ctrl+K anywhere, or the search icon in the top bar).
 *
 * A teller types a name, phone, customer number or account number and jumps
 * straight to it, without going through the menus first.
 *
 * Server calls:
 *  - nothing until at least 2 characters are typed, and 300 ms after the last key;
 *  - only the lists this user may read: customers needs customers:read,
 *    accounts needs accounting:read. A user with neither never sees the window;
 *  - 5 results each, from the branch's own lists (the server already limits
 *    them to the user's branch).
 */
@Component({
  selector: 'app-quick-search',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './quick-search.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class QuickSearchComponent implements OnChanges, OnDestroy {
  @Input() visible = false;
  @Output() visibleChange = new EventEmitter<boolean>();
  @ViewChild('box') box?: ElementRef<HTMLInputElement>;

  private http = inject(HttpClient);
  private router = inject(Router);
  private auth = inject(AuthService);
  private cdr = inject(ChangeDetectorRef);
  private translate = inject(TranslateService);
  private destroy$ = new Subject<void>();
  private typed$ = new Subject<string>();

  term = '';
  hits: QuickSearchHit[] = [];
  active = 0;
  loading = false;
  searched = false;

  constructor() {
    this.typed$.pipe(
      map((t) => t.trim()),
      debounceTime(300),
      distinctUntilChanged(),
      tap((t) => { if (t.length < 2) { this.hits = []; this.searched = false; this.loading = false; this.cdr.markForCheck(); } }),
      filter((t) => t.length >= 2),
      tap(() => { this.loading = true; this.cdr.markForCheck(); }),
      switchMap((t) => this.search(t).pipe(map((hits) => ({ t, hits })))),
      takeUntil(this.destroy$),
    ).subscribe(({ t, hits }) => {
      this.hits = hits;
      this.searchedTerm = t;
      this.active = 0;
      this.loading = false;
      this.searched = true;
      this.cdr.markForCheck();
      // Enter was pressed while these results were still on their way.
      if (this.openWhenReady && t === this.term.trim()) { this.openWhenReady = false; if (hits[0]) this.open(hits[0]); }
    });
  }

  /** Whether this user has anything quick search can find. */
  static canUse(auth: AuthService): boolean {
    const p = auth.getUserProfile();
    return !!p?.branchId && (auth.hasPermission('customers', 'read') || auth.hasPermission('accounting', 'read'));
  }

  ngOnChanges(): void {
    if (!this.visible) return;
    this.term = ''; this.hits = []; this.searched = false; this.active = 0; this.searchedTerm = ''; this.openWhenReady = false;
    setTimeout(() => this.box?.nativeElement.focus(), 30);
  }

  ngOnDestroy(): void { this.destroy$.next(); this.destroy$.complete(); }

  /** The text the shown results belong to, and whether Enter is waiting for newer ones. */
  private searchedTerm = '';
  private openWhenReady = false;

  onType(): void { this.openWhenReady = false; this.typed$.next(this.term); }

  private search(term: string) {
    const p = this.auth.getUserProfile();
    const base = `/banks/${p?.bankId}/branches/${p?.branchId}`;
    const params = new HttpParams().set('search', term).set('limit', 5).set('offset', 0);
    const rows = (r: any): any[] => r?.data ?? (Array.isArray(r) ? r : []);
    const customers$ = this.auth.hasPermission('customers', 'read')
      ? this.http.get<any>(`${base}/customers`, { params }).pipe(map(rows), catchError(() => of([])))
      : of([]);
    const accounts$ = this.auth.hasPermission('accounting', 'read')
      ? this.http.get<any>(`${base}/accounts`, { params }).pipe(map(rows), catchError(() => of([])))
      : of([]);
    return forkJoin([customers$, accounts$]).pipe(map(([cs, as]) => this.rank(term, [
      ...cs.map((c: any): QuickSearchHit => ({
        kind: 'customer',
        id: c.id,
        title: [c.firstName, c.middleName, c.lastName].filter(Boolean).join(' '),
        subtitle: [c.customerNumber, c.phoneNumber].filter(Boolean).join(' · '),
        link: ['/branch/customers', c.id],
      })),
      ...as.map((a: any): QuickSearchHit => ({
        kind: 'account',
        id: a.id,
        title: a.accountNumber,
        subtitle: [a.product?.productName ?? accountTypeLabel(a.accountType, this.translate), [a.customer?.firstName, a.customer?.lastName].filter(Boolean).join(' ')].filter(Boolean).join(' · '),
        link: ['/branch/accounts', a.id],
      })),
    ])));
  }

  /**
   * Customers come first, except when the text is an exact account number:
   * the customer search also matches account numbers, so without this the
   * account's owner would sit on top and Enter would open the wrong page.
   */
  private rank(term: string, hits: QuickSearchHit[]): QuickSearchHit[] {
    const t = term.toLowerCase();
    const exact = hits.filter((h) => h.kind === 'account' && h.title.toLowerCase() === t);
    return exact.length ? [...exact, ...hits.filter((h) => !exact.includes(h))] : hits;
  }

  onKey(e: KeyboardEvent): void {
    if (e.key === 'ArrowDown') { e.preventDefault(); this.active = Math.min(this.active + 1, this.hits.length - 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); this.active = Math.max(this.active - 1, 0); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      // Results on screen may still be for what was typed a moment ago;
      // then open the first result of the current text once it arrives.
      if (this.term.trim() !== this.searchedTerm) { if (this.term.trim().length >= 2) this.openWhenReady = true; return; }
      const h = this.hits[this.active]; if (h) this.open(h);
    }
    else if (e.key === 'Escape') { e.preventDefault(); this.close(); }
  }

  open(h: QuickSearchHit): void {
    this.close();
    this.router.navigate(h.link);
  }

  close(): void { this.visibleChange.emit(false); }

  /** Esc closes the search even before the box has taken focus. */
  @HostListener('document:keydown.escape')
  onEscape(): void { if (this.visible) this.close(); }
}
