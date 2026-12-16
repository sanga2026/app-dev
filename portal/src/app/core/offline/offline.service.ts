import { Injectable, NgZone, inject, signal, computed } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../features/auth/auth.service';
import { NetworkService } from '../services/network.service';
import { OfflineDb, OfflineCrypto, OFFLINE_PASS_KEY } from './offline-db';
import {
  OfflineEntry, OfflinePass, OfflineSnapshot, SyncSummary,
} from './offline.models';

export const OFFLINE_FEATURE = 'offline-counter';
/** Posted entries stay on the PC this long so a receipt can be reprinted. */
const KEEP_POSTED_DAYS = 7;
/** Refresh the member list this often while online. */
const SNAPSHOT_EVERY_MS = 30 * 60_000;

type SyncState = 'idle' | 'sending' | 'needs-sign-in' | 'paused';

/**
 * The Offline counter (docs/offline-mode.md): takes money in while the line
 * is down, keeps it on this PC, and sends it when the line is back.
 *
 * Sending uses fetch() directly instead of HttpClient on purpose: the app's
 * interceptor signs the person out on a 401 and refuses every call while
 * offline. Neither is right here — an expired sign-in must only pause
 * sending, never throw away the screen or the entries.
 */
@Injectable({ providedIn: 'root' })
export class OfflineService {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private network = inject(NetworkService);
  private translate = inject(TranslateService);
  private zone = inject(NgZone);

  readonly online = signal(true);
  readonly pass = signal<OfflinePass | null>(this.readPass());
  readonly entries = signal<OfflineEntry[]>([]);
  readonly syncState = signal<SyncState>('idle');
  readonly lastSync = signal<SyncSummary | null>(null);
  readonly snapshotAt = signal<string | null>(null);

  readonly mine = computed(() => this.entries().filter((e) => e.userId === this.currentUserId()));
  readonly waiting = computed(() => this.mine().filter((e) => e.status === 'WAITING'));
  readonly inReview = computed(() => this.mine().filter((e) => e.status === 'REVIEW'));
  readonly refused = computed(() => this.mine().filter((e) => e.status === 'REFUSED'));
  /** Taken on this PC by someone else, still waiting for them to sign in. */
  readonly othersWaiting = computed(() =>
    this.entries().filter((e) => e.status === 'WAITING' && e.userId !== this.currentUserId()),
  );
  readonly waitingTotal = computed(() => this.waiting().reduce((s, e) => s + e.amount, 0));

  private started = false;
  private snapshotTimer: ReturnType<typeof setInterval> | null = null;
  private sending: Promise<void> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  /** Called once from AppComponent. */
  start(): void {
    if (this.started || typeof indexedDB === 'undefined') return;
    this.started = true;
    // Entries must be read from disk before the first "online" check, or a
    // reload would think nothing is waiting.
    void this.loadEntries().then(() => {
      this.network.isOnline$.subscribe((up) => {
        this.zone.run(() => this.online.set(up));
        if (up) void this.whenOnline();
      });
    });
    this.snapshotTimer = setInterval(() => {
      if (this.online()) void this.refreshCopies();
    }, SNAPSHOT_EVERY_MS);
  }

  private currentUserId(): string | null {
    // Signed in → that person. Not signed in (offline after the sign-in
    // ran out) → whoever holds the offline pass on this PC.
    return this.auth.getUserProfile()?.id ?? this.pass()?.userId ?? null;
  }

  /* ── Offline pass ──────────────────────────────────────────────────── */

  private readPass(): OfflinePass | null {
    try {
      const raw = localStorage.getItem(OFFLINE_PASS_KEY);
      return raw ? (JSON.parse(raw) as OfflinePass) : null;
    } catch {
      return null;
    }
  }

  /** The pass is usable: not past the bank's offline limit. */
  passValid(p: OfflinePass | null = this.pass()): boolean {
    return !!p && new Date(p.validUntil).getTime() > Date.now();
  }

  /** Can the person signed in now use the counter at all? */
  eligible(): boolean {
    const p = this.auth.getUserProfile();
    if (!p?.bankId || !p?.branchId) return false;
    if (this.auth.isFeatureExcluded(OFFLINE_FEATURE)) return false;
    return this.auth.hasPermission('accounting', 'create') || this.auth.hasPermission('loans', 'repay');
  }

  /** While online and signed in: renew the pass and the member list, then
   *  send anything waiting. */
  private async whenOnline(): Promise<void> {
    await this.refreshCopies();
    await this.syncNow();
  }

  /** Renew the pass + encrypted member list. Safe to call any time. */
  async refreshCopies(): Promise<void> {
    if (!this.online() || !this.auth.isLoggedIn()) return;
    if (!this.eligible()) {
      // Feature switched off or role changed: nothing should stay behind.
      if (this.pass()) { localStorage.removeItem(OFFLINE_PASS_KEY); this.pass.set(null); }
      return;
    }
    const profile = this.auth.getUserProfile();
    try {
      const snap = await firstValueFrom(
        this.http.get<OfflineSnapshot>(`/banks/${profile.bankId}/branches/${profile.branchId}/offline/snapshot`),
      );
      await OfflineDb.setKv('snapshot', await OfflineCrypto.seal(snap));
      this.snapshotAt.set(snap.takenAt);
      const now = new Date();
      const pass: OfflinePass = {
        userId: profile.id,
        name: profile.fullName || profile.username || '',
        bankId: profile.bankId,
        bankName: snap.bank?.name ?? null,
        branchId: profile.branchId,
        branchName: snap.branch?.name ?? null,
        branchCode: snap.branch?.code ?? null,
        canDeposit: this.auth.hasPermission('accounting', 'create'),
        canRepay: this.auth.hasPermission('loans', 'repay'),
        canReview: this.auth.hasPermission('accounting', 'reverse'),
        maxDays: snap.maxDays,
        savedAt: now.toISOString(),
        validUntil: new Date(now.getTime() + snap.maxDays * 86_400_000).toISOString(),
      };
      localStorage.setItem(OFFLINE_PASS_KEY, JSON.stringify(pass));
      this.pass.set(pass);
      // The signed-in person may have changed: recompute "my entries".
      this.entries.update((l) => [...l]);
      // Fetch the counter screen now, so the installed app has it on disk
      // before the line goes down.
      void import('../../features/offline-counter/offline-counter.component').catch(() => undefined);
    } catch {
      /* stays on the last good copy */
    }
  }

  async snapshot(): Promise<OfflineSnapshot | null> {
    try {
      const snap = await OfflineCrypto.open<OfflineSnapshot>(await OfflineDb.getKv('snapshot'));
      if (snap) this.snapshotAt.set(snap.takenAt);
      return snap;
    } catch {
      return null;
    }
  }

  /* ── Entries ───────────────────────────────────────────────────────── */

  async loadEntries(): Promise<void> {
    try {
      const all = await OfflineDb.all<OfflineEntry>('entries');
      const cutoff = Date.now() - KEEP_POSTED_DAYS * 86_400_000;
      const keep: OfflineEntry[] = [];
      for (const e of all) {
        const done = e.status === 'POSTED' || e.status === 'REJECTED';
        if (done && new Date(e.sentAt ?? e.takenAt).getTime() < cutoff) {
          await OfflineDb.remove('entries', e.id);
        } else keep.push(e);
      }
      keep.sort((a, b) => b.takenAt.localeCompare(a.takenAt));
      this.zone.run(() => this.entries.set(keep));
    } catch {
      this.entries.set([]);
    }
  }

  private async deviceId(): Promise<string> {
    let id = await OfflineDb.getKv<string>('deviceId');
    if (!id) {
      id = crypto.randomUUID();
      await OfflineDb.setKv('deviceId', id);
    }
    return id;
  }

  /** Receipt number: OFF-<branch code>-<4 of this PC>-<counter>. */
  private async receiptNo(deviceId: string): Promise<string> {
    const seq = await OfflineDb.nextSequence();
    const branch = (this.pass()?.branchCode || 'BR').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20) || 'BR';
    const pc = deviceId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase();
    return `OFF-${branch}-${pc}-${String(seq).padStart(4, '0')}`;
  }

  /** Save one entry on this PC. It is sent straight away if the line is up. */
  async take(input: {
    label: OfflineEntry['label'];
    accountNumber: string;
    customerName: string | null;
    amount: number;
    note: string | null;
    balanceShown: number | null;
  }): Promise<OfflineEntry> {
    const pass = this.pass();
    if (!pass || !this.passValid(pass)) throw new Error('OFFLINE.PASS_EXPIRED');
    const deviceId = await this.deviceId();
    const entry: OfflineEntry = {
      id: crypto.randomUUID(),
      userId: pass.userId,
      bankId: pass.bankId,
      branchId: pass.branchId,
      kind: input.label === 'LOAN_REPAYMENT' ? 'LOAN_REPAYMENT' : 'DEPOSIT',
      label: input.label,
      accountNumber: input.accountNumber.trim().toUpperCase(),
      customerName: input.customerName?.trim() || null,
      amount: Math.round(input.amount * 100) / 100,
      note: input.note?.trim() || null,
      takenAt: new Date().toISOString(),
      provisionalNo: await this.receiptNo(deviceId),
      deviceId,
      status: 'WAITING',
      attempts: 0,
      lastError: null,
      postedFor: null,
      problem: null,
      sentAt: null,
      balanceShown: input.balanceShown,
      balanceAsOf: this.snapshotAt(),
    };
    await OfflineDb.put('entries', entry);
    this.entries.update((list) => [entry, ...list]);
    if (this.online()) void this.syncNow();
    return entry;
  }

  private async save(e: OfflineEntry): Promise<void> {
    await OfflineDb.put('entries', e);
    this.zone.run(() => this.entries.update((list) => list.map((x) => (x.id === e.id ? e : x))));
  }

  /* ── Sending ───────────────────────────────────────────────────────── */

  /** Send this person's waiting entries, oldest first, one at a time. */
  syncNow(): Promise<void> {
    if (!this.sending) {
      this.sending = this.runSync().finally(() => { this.sending = null; });
    }
    return this.sending;
  }

  private async runSync(): Promise<void> {
    if (!this.online()) return;
    const profile = this.auth.isLoggedIn() ? this.auth.getUserProfile() : null;
    const anyWaiting = this.entries().some((e) => e.status === 'WAITING');
    if (!profile?.id) {
      if (anyWaiting) this.syncState.set('needs-sign-in');
      return;
    }
    const queue = this.entries()
      .filter((e) => e.status === 'WAITING' && e.userId === profile.id)
      .sort((a, b) => a.takenAt.localeCompare(b.takenAt));
    const summary: SyncSummary = { at: new Date().toISOString(), posted: 0, review: 0, refused: 0 };
    if (queue.length) this.syncState.set('sending');

    for (const entry of queue) {
      const r = await this.send(entry);
      if (r === 'stop') { this.lastSyncMaybe(summary); return; }
      if (r === 'POSTED') summary.posted++;
      else if (r === 'REVIEW') summary.review++;
      else if (r === 'REFUSED') summary.refused++;
    }
    this.lastSyncMaybe(summary);
    if (this.syncState() !== 'needs-sign-in' && this.syncState() !== 'paused') this.syncState.set('idle');
    await this.checkReviewOutcomes(profile);
  }

  private lastSyncMaybe(s: SyncSummary): void {
    if (s.posted + s.review + s.refused > 0) this.lastSync.set(s);
  }

  private async send(entry: OfflineEntry): Promise<'POSTED' | 'REVIEW' | 'REFUSED' | 'stop'> {
    const path = entry.kind === 'DEPOSIT' ? 'deposit' : 'repayment';
    const url = `${environment.apiUrl}/banks/${entry.bankId}/branches/${entry.branchId}/offline/entries/${path}/${entry.id}`;
    const body = JSON.stringify({
      deviceId: entry.deviceId,
      accountNumber: entry.accountNumber,
      customerName: entry.customerName ?? undefined,
      amount: entry.amount,
      note: entry.note ?? undefined,
      takenAt: entry.takenAt,
      provisionalNo: entry.provisionalNo,
    });

    let res: Response;
    try {
      res = await this.authorisedFetch(url, { method: 'PUT', body });
    } catch {
      return 'stop'; // line dropped again; try at the next "online"
    }
    if (res.status === 401) { this.syncState.set('needs-sign-in'); return 'stop'; }
    if (res.status === 429 || res.status >= 500) {
      // Busy or a server hiccup — never mark the entry; try again shortly.
      this.syncState.set('paused');
      this.scheduleRetry(res.status === 429 ? 30_000 : 60_000);
      return 'stop';
    }

    const data = await res.json().catch(() => ({}));
    entry.attempts++;
    entry.sentAt = new Date().toISOString();
    if (res.ok) {
      entry.status = data.status === 'POSTED' ? 'POSTED' : data.status === 'REJECTED' ? 'REJECTED' : 'REVIEW';
      entry.postedFor = data.postedFor ?? null;
      entry.problem = data.problem ?? null;
      entry.lastError = null;
      await this.save(entry);
      return entry.status === 'POSTED' ? 'POSTED' : 'REVIEW';
    }
    // 400/403/404/409: the server refused the entry itself. It will never
    // go through as it is, so stop retrying and show the reason.
    entry.status = 'REFUSED';
    entry.problem = Array.isArray(data.message) ? data.message.join(' ') : (data.message || `HTTP ${res.status}`);
    await this.save(entry);
    return 'REFUSED';
  }

  /** fetch with the sign-in, renewing it once if it ran out. */
  private async authorisedFetch(url: string, init: RequestInit): Promise<Response> {
    const call = () => fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        'X-Language': this.translate.currentLang || 'en',
        Authorization: `Bearer ${this.auth.getToken() ?? ''}`,
      },
    });
    let res = await call();
    if (res.status === 401 && this.auth.getRefreshToken() && !this.auth.isRefreshing()) {
      try {
        await firstValueFrom(this.auth.refreshToken());
        res = await call();
      } catch {
        /* stays 401 → "sign in again" */
      }
    }
    return res;
  }

  private scheduleRetry(ms: number): void {
    if (this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.syncState.set('idle');
      void this.syncNow();
    }, ms);
  }

  /** A manager may have settled entries that were sent for review. */
  private async checkReviewOutcomes(profile: { bankId: string; branchId: string }): Promise<void> {
    const ids = this.entries().filter((e) => e.status === 'REVIEW').map((e) => e.id).slice(0, 200);
    if (!ids.length) return;
    try {
      const url = `${environment.apiUrl}/banks/${profile.bankId}/branches/${profile.branchId}/offline/entries/outcomes`;
      const res = await this.authorisedFetch(url, { method: 'POST', body: JSON.stringify({ ids }) });
      if (!res.ok) return;
      const results: Array<{ id: string; status: string; postedFor: string | null; problem: string | null }> = await res.json();
      for (const r of results) {
        const e = this.entries().find((x) => x.id === r.id);
        if (!e) continue;
        const next = r.status === 'POSTED' ? 'POSTED' : r.status === 'REJECTED' ? 'REJECTED' : 'REVIEW';
        if (next !== e.status) await this.save({ ...e, status: next, postedFor: r.postedFor, problem: r.problem });
      }
    } catch {
      /* next time */
    }
  }

  /* ── Export ────────────────────────────────────────────────────────── */

  /** Every entry still on this PC as a CSV file — the paper trail if the PC
   *  must be replaced before it could send. */
  exportCsv(): void {
    const head = ['Receipt', 'Taken at', 'Type', 'Account', 'Name', 'Amount', 'Note', 'Status', 'Posted for', 'Problem', 'Taken by (user id)'];
    const cell = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      const safe = /^[=+\-@]/.test(s) ? `'${s}` : s; // no formulas when opened in Excel
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const rows = [...this.entries()]
      .sort((a, b) => a.takenAt.localeCompare(b.takenAt))
      .map((e) => [e.provisionalNo, e.takenAt, e.label, e.accountNumber, e.customerName, e.amount.toFixed(2), e.note, e.status, e.postedFor, e.problem, e.userId].map(cell).join(','));
    const blob = new Blob(['﻿' + [head.map(cell).join(','), ...rows].join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `offline-entries-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5_000);
  }
}
