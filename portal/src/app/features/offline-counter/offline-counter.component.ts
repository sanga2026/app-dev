import { Component, OnInit, computed, inject, signal, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { OfflineService } from '../../core/offline/offline.service';
import { OfflineEntry, OfflineSnapshot, SnapshotAccount, SnapshotLoan } from '../../core/offline/offline.models';
import { AuthService } from '../auth/auth.service';
import { OfflineBannerComponent } from '../../shared/components/offline-banner/offline-banner.component';

type Tab = 'take' | 'entries' | 'review';
type Label = OfflineEntry['label'];

interface Pick {
  accountNumber: string;
  name: string | null;
  customerNumber: string | null;
  /** Balance (deposits) or amount due (loans) when the list was saved. */
  figure: number | null;
  maximumBalance: number | null;
}

interface ReviewItem {
  id: string;
  kind: 'DEPOSIT' | 'LOAN_REPAYMENT';
  status: string;
  accountNumber: string;
  customerName: string | null;
  amount: number;
  note: string | null;
  takenAt: string;
  provisionalNo: string;
  takenBy: string | null;
  problem: string | null;
  resolvedBy: string | null;
  resolutionNote: string | null;
}

/** Largest amount accepted in one entry (matches the API's limit). */
const MAX_AMOUNT = 9_999_999_999;

/**
 * The Offline counter (docs/offline-mode.md). Works with no connection:
 * deposits, pigmy collections and loan repayments are saved on this PC
 * with a temporary receipt number and sent when the line returns.
 */
@Component({
  selector: 'app-offline-counter',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, TranslateModule, OfflineBannerComponent],
  templateUrl: './offline-counter.component.html',
})
export class OfflineCounterComponent implements OnInit {
  readonly offline = inject(OfflineService);
  private auth = inject(AuthService);
  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private translate = inject(TranslateService);

  readonly tab = signal<Tab>('take');
  readonly pass = this.offline.pass;
  readonly snapshot = signal<OfflineSnapshot | null>(null);
  readonly snapshotLoaded = signal(false);

  // ── Take money in ──
  readonly label = signal<Label>('DEPOSIT');
  readonly query = signal('');
  readonly picked = signal<Pick | null>(null);
  manualAccount = '';
  manualName = '';
  amount: number | null = null;
  note = '';
  readonly saving = signal(false);
  readonly formError = signal<string | null>(null);
  readonly justTaken = signal<OfflineEntry | null>(null);
  readonly confirming = signal(false);
  /** The entry just saved, as it is now (it may have been sent since). */
  readonly justTakenLive = computed(() => {
    const id = this.justTaken()?.id;
    return id ? this.offline.entries().find((x) => x.id === id) ?? this.justTaken() : null;
  });

  // ── Review (managers, online) ──
  readonly reviewItems = signal<ReviewItem[]>([]);
  readonly reviewLoading = signal(false);
  readonly reviewError = signal<string | null>(null);
  readonly rejecting = signal<ReviewItem | null>(null);
  rejectReason = '';
  readonly acting = signal<string | null>(null);

  readonly signedIn = computed(() => this.offline.online() && this.auth.isLoggedIn());
  readonly canReview = computed(() => !!this.pass()?.canReview && this.signedIn());

  readonly labels = computed<Label[]>(() => {
    const p = this.pass();
    const out: Label[] = [];
    if (p?.canDeposit) out.push('DEPOSIT', 'PIGMY');
    if (p?.canRepay) out.push('LOAN_REPAYMENT');
    return out;
  });

  readonly matches = computed<Pick[]>(() => {
    const snap = this.snapshot();
    const q = this.query().trim().toLowerCase();
    if (!snap || q.length < 2) return [];
    const hit = (a: { accountNumber: string; name: string | null; customerNumber: string | null }) =>
      a.accountNumber.toLowerCase().includes(q)
      || (a.customerNumber ?? '').toLowerCase().includes(q)
      || (a.name ?? '').toLowerCase().includes(q)
      || this.localName(a as SnapshotAccount).toLowerCase().includes(q);
    if (this.label() === 'LOAN_REPAYMENT') {
      return snap.loans.filter(hit).slice(0, 8).map((l: SnapshotLoan) => ({
        accountNumber: l.accountNumber, name: l.name, customerNumber: l.customerNumber,
        figure: l.due, maximumBalance: null,
      }));
    }
    const pigmy = this.label() === 'PIGMY';
    return snap.accounts
      .filter((a) => (pigmy ? a.accountType === 'PIGMY' : a.accountType !== 'PIGMY'))
      .filter(hit)
      .slice(0, 8)
      .map((a) => ({
        accountNumber: a.accountNumber, name: a.name, customerNumber: a.customerNumber,
        figure: a.balance, maximumBalance: a.maximumBalance,
      }));
  });

  /** Warn (not block) when a deposit would pass the account's upper limit. */
  readonly overLimit = computed(() => {
    const p = this.picked();
    return !!p?.maximumBalance && p.figure !== null && this.amount !== null
      && p.figure + this.amount > p.maximumBalance;
  });

  constructor() {
    // Going back online on this page: pick up anything settled meanwhile.
    effect(() => {
      if (this.offline.online() && this.tab() === 'review') void this.loadReview();
    });
  }

  async ngOnInit(): Promise<void> {
    const t = this.route.snapshot.queryParamMap.get('tab') as Tab | null;
    if (t === 'entries' || t === 'review') this.tab.set(t);
    if (!this.labels().includes(this.label())) this.label.set(this.labels()[0] ?? 'DEPOSIT');
    await this.offline.loadEntries();
    if (this.signedIn()) await this.offline.refreshCopies();
    this.snapshot.set(await this.offline.snapshot());
    this.snapshotLoaded.set(true);
  }

  localName(a: { localizedNames?: Record<string, Record<string, string>> | null; name: string | null }): string {
    const lang = this.translate.currentLang;
    const n = a.localizedNames?.[lang];
    if (!n) return '';
    return [n['firstName'], n['middleName'], n['lastName']].filter(Boolean).join(' ');
  }

  setLabel(l: Label): void {
    this.label.set(l);
    this.clearPick();
  }

  choose(p: Pick): void {
    this.picked.set(p);
    this.query.set('');
    this.formError.set(null);
  }

  clearPick(): void {
    this.picked.set(null);
    this.manualAccount = '';
    this.manualName = '';
  }

  private accountForEntry(): { accountNumber: string; name: string | null; figure: number | null } | null {
    const p = this.picked();
    if (p) return { accountNumber: p.accountNumber, name: p.name, figure: p.figure };
    const acc = this.manualAccount.trim().toUpperCase();
    if (!acc) return null;
    return { accountNumber: acc, name: this.manualName.trim() || null, figure: null };
  }

  /** First press checks; the person then confirms what will go on the receipt. */
  review(): void {
    this.formError.set(null);
    const acc = this.accountForEntry();
    if (!acc) return this.formError.set('OFFLINE.COUNTER.ERR_ACCOUNT');
    if (!/^[A-Z0-9/-]{1,40}$/.test(acc.accountNumber)) return this.formError.set('OFFLINE.COUNTER.ERR_ACCOUNT_FORMAT');
    const amt = Number(this.amount);
    if (!amt || amt <= 0 || amt > MAX_AMOUNT || Math.round(amt * 100) !== amt * 100) {
      return this.formError.set('OFFLINE.COUNTER.ERR_AMOUNT');
    }
    if (!this.offline.passValid()) return this.formError.set('OFFLINE.COUNTER.ERR_PASS_EXPIRED');
    this.confirming.set(true);
  }

  async confirm(): Promise<void> {
    const acc = this.accountForEntry();
    if (!acc || this.saving()) return;
    this.saving.set(true);
    try {
      const entry = await this.offline.take({
        label: this.label(),
        accountNumber: acc.accountNumber,
        customerName: acc.name,
        amount: Number(this.amount),
        note: this.note.trim().slice(0, 200) || null,
        balanceShown: acc.figure,
      });
      this.justTaken.set(entry);
      this.confirming.set(false);
      this.clearPick();
      this.amount = null;
      this.note = '';
    } catch {
      this.formError.set('OFFLINE.COUNTER.ERR_SAVE');
      this.confirming.set(false);
    } finally {
      this.saving.set(false);
    }
  }

  savedMessage(e: OfflineEntry): string {
    if (e.status === 'POSTED') return 'OFFLINE.COUNTER.SAVED_POSTED';
    if (e.status === 'REVIEW' || e.status === 'REFUSED') return 'OFFLINE.COUNTER.SAVED_REVIEW';
    return this.offline.online() ? 'OFFLINE.COUNTER.SAVED_ONLINE' : 'OFFLINE.COUNTER.SAVED_OFFLINE';
  }

  newEntry(): void {
    this.justTaken.set(null);
  }

  /* ── Receipt ─────────────────────────────────────────────────────── */

  print(e: OfflineEntry): void {
    const t = (k: string, p?: object) => this.translate.instant(k, p);
    const pass = this.pass();
    const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
    const when = new Date(e.takenAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
    const amount = '₹' + e.amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const statusLine = e.status === 'POSTED'
      ? t('OFFLINE.RECEIPT.POSTED', { date: e.postedFor ?? '' })
      : t('OFFLINE.RECEIPT.PENDING');
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(e.provisionalNo)}</title>
<style>body{font:13px/1.45 system-ui,sans-serif;margin:0;padding:18px;color:#111;max-width:340px}
h1{font-size:15px;margin:0}h2{font-size:12px;font-weight:600;margin:2px 0 12px;color:#444}
table{width:100%;border-collapse:collapse}td{padding:3px 0;vertical-align:top}td:last-child{text-align:right;font-weight:600}
.amt{font-size:20px;font-weight:700;text-align:center;margin:12px 0;border:1px dashed #999;padding:8px}
.note{font-size:11px;color:#333;border-top:1px solid #ccc;margin-top:12px;padding-top:8px}
.sign{margin-top:28px;display:flex;justify-content:space-between;font-size:11px;color:#555}</style></head><body>
<h1>${esc(pass?.bankName ?? '')}</h1><h2>${esc(pass?.branchName ?? '')}</h2>
<table>
<tr><td>${esc(t('OFFLINE.RECEIPT.TITLE'))}</td><td>${esc(t('OFFLINE.LABEL.' + e.label))}</td></tr>
<tr><td>${esc(t('OFFLINE.RECEIPT.NUMBER'))}</td><td>${esc(e.provisionalNo)}</td></tr>
<tr><td>${esc(t('OFFLINE.RECEIPT.TAKEN_AT'))}</td><td>${esc(when)}</td></tr>
<tr><td>${esc(t('OFFLINE.RECEIPT.ACCOUNT'))}</td><td>${esc(e.accountNumber)}</td></tr>
${e.customerName ? `<tr><td>${esc(t('OFFLINE.RECEIPT.NAME'))}</td><td>${esc(e.customerName)}</td></tr>` : ''}
<tr><td>${esc(t('OFFLINE.RECEIPT.RECEIVED_BY'))}</td><td>${esc(pass?.name ?? '')}</td></tr>
</table>
<div class="amt">${esc(amount)}</div>
<div class="note">${esc(statusLine)}</div>
<div class="sign"><span>${esc(t('OFFLINE.RECEIPT.MEMBER_SIGN'))}</span><span>${esc(t('OFFLINE.RECEIPT.STAFF_SIGN'))}</span></div>
<script>window.onload=function(){window.print();setTimeout(function(){window.close()},300)}</script>
</body></html>`;
    const w = window.open('', '_blank', 'width=420,height=640');
    if (!w) return;
    w.document.open();
    w.document.write(html);
    w.document.close();
  }

  /* ── Entries on this PC ──────────────────────────────────────────── */

  readonly myEntries = computed(() => this.offline.mine());

  statusClass(s: OfflineEntry['status']): string {
    return {
      WAITING: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
      POSTED: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300',
      REVIEW: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300',
      REJECTED: 'bg-ink-100 text-ink-700 dark:bg-slate-800 dark:text-slate-300',
      REFUSED: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300',
    }[s];
  }

  sendNow(): void {
    void this.offline.syncNow();
  }

  /* ── Review (manager, online) ────────────────────────────────────── */

  private base(): string {
    const p = this.pass()!;
    return `/banks/${p.bankId}/branches/${p.branchId}/offline/entries`;
  }

  setTab(t: Tab): void {
    this.tab.set(t);
    this.router.navigate([], { queryParams: { tab: t === 'take' ? null : t }, replaceUrl: true });
  }

  async loadReview(): Promise<void> {
    if (!this.canReview() || this.reviewLoading()) return;
    this.reviewLoading.set(true);
    this.reviewError.set(null);
    try {
      const res = await firstValueFrom(
        this.http.get<{ items: ReviewItem[] }>(this.base(), { params: { status: 'NEEDS_REVIEW', limit: 100 } }),
      );
      this.reviewItems.set(res.items);
    } catch (e: any) {
      this.reviewError.set(e?.error?.message || 'OFFLINE.REVIEW.LOAD_FAILED');
    } finally {
      this.reviewLoading.set(false);
    }
  }

  async postToday(item: ReviewItem): Promise<void> {
    this.acting.set(item.id);
    this.reviewError.set(null);
    try {
      const r = await firstValueFrom(this.http.post<{ status: string; problem: string | null }>(`${this.base()}/${item.id}/post-today`, {}));
      if (r.status !== 'POSTED') this.reviewError.set(r.problem || 'OFFLINE.REVIEW.STILL_NOT_POSTED');
      await this.loadReview();
    } catch (e: any) {
      this.reviewError.set(e?.error?.message || 'OFFLINE.REVIEW.ACTION_FAILED');
    } finally {
      this.acting.set(null);
    }
  }

  openReject(item: ReviewItem): void {
    this.rejecting.set(item);
    this.rejectReason = '';
  }

  async confirmReject(): Promise<void> {
    const item = this.rejecting();
    const reason = this.rejectReason.trim();
    if (!item || !reason) return;
    this.acting.set(item.id);
    try {
      await firstValueFrom(this.http.post(`${this.base()}/${item.id}/reject`, { reason: reason.slice(0, 255) }));
      this.rejecting.set(null);
      await this.loadReview();
    } catch (e: any) {
      this.reviewError.set(e?.error?.message || 'OFFLINE.REVIEW.ACTION_FAILED');
    } finally {
      this.acting.set(null);
    }
  }

  backToApp(): void {
    this.router.navigate([this.auth.resolvePostLoginRoute()]);
  }
}
