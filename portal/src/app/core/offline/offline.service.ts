import { Injectable, NgZone, inject, signal, computed } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { HttpClient, HttpErrorResponse, HttpHeaders, HttpRequest, HttpResponse } from '@angular/common/http';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom, config as rxConfig } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../features/auth/auth.service';
import { NetworkService } from '../services/network.service';
import { OfflineDb, OfflineCrypto, OFFLINE_PASS_KEY, Sealed } from './offline-db';
import {
  NEEDS_INTERNET, OfflineEntry, OfflineLabel, OfflinePass, OfflineSnapshot, SnapshotAccount,
  SnapshotCustomer, SyncSummary,
} from './offline.models';

export const OFFLINE_FEATURE = 'offline-counter';
/** Posted entries stay on the PC this long so a receipt can be reprinted. */
const KEEP_POSTED_DAYS = 7;
/** Refresh the member list this often while online. */
const SNAPSHOT_EVERY_MS = 30 * 60_000;
/** Saved pages kept at most; the oldest go first. */
const MAX_SAVED_PAGES = 3000;
/** Never saved for offline use. */
const NO_SAVE = /\/(auth|documents|offline|health|system-logs|socket\.io|i18n)(\/|$|\?)/;
/** Ids given to customers and accounts created offline until they are sent. */
export const OFFLINE_ID_PREFIX = 'off_';

type SyncState = 'idle' | 'sending' | 'needs-sign-in' | 'paused';

interface SavedPage { key: string; savedAt: string; body: Sealed }

/**
 * Offline mode in the normal screens (docs/offline-mode.md).
 *
 * While online it keeps, on this PC: an "offline pass" (who may work
 * offline), an encrypted copy of the branch's customers, accounts and loans,
 * and an encrypted copy of every page's data the person opens.
 *
 * While offline, the app's HTTP interceptor hands every request to
 * {@link handleOffline}:
 *  - reading a page → answered from the saved copy;
 *  - a deposit / pigmy collection, loan repayment, new customer or account
 *    opening → saved here as an entry with a temporary receipt number, and
 *    answered as if it had worked, so the screen carries on as normal;
 *  - anything else (withdrawals, transfers, approvals, edits …) → refused
 *    with "needs an internet connection".
 *
 * When the line returns the entries are sent, oldest first. Sending uses
 * fetch() rather than HttpClient: the interceptor signs the person out on a
 * 401, and an expired sign-in must only pause sending, never drop entries.
 */
@Injectable({ providedIn: 'root' })
export class OfflineService {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private network = inject(NetworkService);
  private router = inject(Router);
  private translate = inject(TranslateService);
  private zone = inject(NgZone);

  readonly online = signal(true);
  readonly pass = signal<OfflinePass | null>(this.readPass());
  readonly entries = signal<OfflineEntry[]>([]);
  readonly syncState = signal<SyncState>('idle');
  readonly lastSync = signal<SyncSummary | null>(null);
  readonly snapshotAt = signal<string | null>(null);
  /** The offline entries panel (layout). */
  readonly panelOpen = signal(false);
  /** Parts of the current page that could not be shown offline (no saved copy). */
  readonly missingOnPage = signal(0);
  /** Set once this PC holds everything needed to work offline. */
  readonly ready = signal(false);
  readonly panelTab = signal<'entries' | 'review'>('entries');
  /** Last entry saved while offline — the layout shows a toast for it. */
  readonly lastQueued = signal<OfflineEntry | null>(null);
  /** Managers: entries of this branch waiting for review on the server. */
  readonly branchReviewCount = signal(0);

  readonly mine = computed(() => this.entries().filter((e) => e.userId === this.currentUserId()));
  readonly waiting = computed(() => this.mine().filter((e) => e.status === 'WAITING'));
  readonly inReview = computed(() => this.mine().filter((e) => e.status === 'REVIEW'));
  readonly refused = computed(() => this.mine().filter((e) => e.status === 'REFUSED'));
  readonly othersWaiting = computed(() =>
    this.entries().filter((e) => e.status === 'WAITING' && e.userId !== this.currentUserId()),
  );
  readonly waitingTotal = computed(() => this.waiting().reduce((s, e) => s + (e.amount ?? 0), 0));

  private started = false;
  private sending: Promise<void> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private snap: OfflineSnapshot | null = null;
  private snapLoaded = false;
  private savesSinceCheck = 0;

  /** Called once from AppComponent. */
  start(): void {
    if (this.started || typeof indexedDB === 'undefined') return;
    this.started = true;
    this.router.events.subscribe((e) => { if (e instanceof NavigationStart) this.missingOnPage.set(0); });
    // A section of a page that was never opened online has no saved copy;
    // its request is refused offline. Many such calls have no error handler,
    // so keep those expected refusals out of the browser's error log.
    const previous = rxConfig.onUnhandledError;
    rxConfig.onUnhandledError = (err: unknown) => {
      if (err instanceof HttpErrorResponse && (err.error as any)?.offline) return;
      if (previous) previous(err);
      else setTimeout(() => { throw err; });
    };
    // Entries must be read from disk before the first "online" check, or a
    // reload would think nothing is waiting.
    void this.loadEntries().then(() => {
      this.network.isOnline$.subscribe((up) => {
        this.zone.run(() => this.online.set(up));
        if (up) void this.whenOnline();
      });
    });
    setInterval(() => { if (this.online()) void this.refreshCopies(); }, SNAPSHOT_EVERY_MS);
  }

  private currentUserId(): string | null {
    return this.auth.getUserProfile()?.id ?? this.pass()?.userId ?? null;
  }

  private base(): string | null {
    const p = this.pass();
    return p ? `/banks/${p.bankId}/branches/${p.branchId}` : null;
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

  /** Offline work is possible right now for the person on this PC. */
  canWorkOffline(): boolean {
    const p = this.pass();
    const me = this.auth.getUserProfile()?.id;
    return this.passValid(p) && (!me || me === p!.userId);
  }

  /** Can the person signed in now work offline at all? */
  eligible(): boolean {
    const p = this.auth.getUserProfile();
    if (!p?.bankId || !p?.branchId) return false;
    // Platform support inside a bank never keeps the bank's data on its PC.
    if (p.supportView) return false;
    if (this.auth.isFeatureExcluded(OFFLINE_FEATURE)) return false;
    return this.auth.hasPermission('accounting', 'create')
      || this.auth.hasPermission('loans', 'repay')
      || this.auth.hasPermission('customers', 'create');
  }

  private async whenOnline(): Promise<void> {
    await this.syncNow();
    await this.refreshCopies();
  }

  /** Renew the pass + encrypted member list. Safe to call any time; calls made
   *  while one is running share it instead of fetching everything again. */
  async refreshCopies(): Promise<void> {
    if (this.refreshing) return this.refreshing;
    this.refreshing = this.doRefreshCopies().finally(() => { this.refreshing = null; });
    return this.refreshing;
  }
  private refreshing: Promise<void> | null = null;

  private async doRefreshCopies(): Promise<void> {
    if (!this.online() || !this.auth.isLoggedIn()) return;
    const profile = this.auth.getUserProfile();
    if (!this.eligible()) {
      if (this.pass()) { localStorage.removeItem(OFFLINE_PASS_KEY); this.pass.set(null); }
      return;
    }
    // A different person signed in on this PC: drop the last person's copies.
    const prev = this.pass();
    if (prev && prev.userId !== profile.id) {
      await OfflineDb.clear('http').catch(() => undefined);
      await OfflineDb.remove('kv', 'snapshot').catch(() => undefined);
      this.snap = null;
    }
    try {
      const snap = await firstValueFrom(
        this.http.get<OfflineSnapshot>(`/banks/${profile.bankId}/branches/${profile.branchId}/offline/snapshot`),
      );
      await OfflineDb.setKv('snapshot', await OfflineCrypto.seal(snap));
      this.snap = snap;
      this.snapLoaded = true;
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
        canAddCustomer: this.auth.hasPermission('customers', 'create'),
        canReview: this.auth.hasPermission('accounting', 'reverse'),
        maxDays: snap.maxDays,
        savedAt: now.toISOString(),
        validUntil: new Date(now.getTime() + snap.maxDays * 86_400_000).toISOString(),
      };
      localStorage.setItem(OFFLINE_PASS_KEY, JSON.stringify(pass));
      this.pass.set(pass);
      this.entries.update((l) => [...l]); // the signed-in person may have changed
      if (pass.canReview) void this.loadBranchReviewCount();
      void this.warmUp(profile.id, profile.bankId, profile.branchId).finally(() => void this.checkReady());
    } catch {
      /* stays on the last good copy */
    }
  }

  /**
   * Is this PC ready to work offline? The offline pass and branch list are
   * saved, the service worker controls the page, and every screen of this
   * version of the app is stored on the PC. Checked again until it is.
   */
  async checkReady(): Promise<boolean> {
    let ok = false;
    try {
      const sw = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined;
      if (this.pass() && this.snapLoaded && sw?.controller && typeof caches !== 'undefined') {
        const manifest = await fetch('/ngsw.json?ngsw-cache-bust=' + Date.now(), { cache: 'no-store' }).then((r) => r.json());
        const files = Object.keys(manifest?.hashTable ?? {}).filter((f) => /\.(js|css)$/.test(f));
        const found = await Promise.all(files.map((f) => caches.match(f).then((r) => !!r)));
        ok = files.length > 0 && found.every(Boolean);
      }
    } catch { ok = false; }
    this.ready.set(ok);
    if (!ok && this.online() && !this.readyTimer) {
      this.readyTimer = setTimeout(() => { this.readyTimer = null; void this.checkReady(); }, 15_000);
    }
    return ok;
  }
  private readyTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Open, in the background, the look-up lists the offline forms need
   * (new customer, new account), so they work on this PC without the
   * internet even if nobody opened those forms today. Each answer is saved
   * by the interceptor like any page. At most every 12 hours per person.
   */
  private async warmUp(userId: string, bankId: string, branchId?: string | null): Promise<void> {
    const key = `warmedAt|${userId}`;
    const last = Number(localStorage.getItem(key) ?? 0);
    if (Date.now() - last < 12 * 3_600_000 || this.warming) return;
    this.warming = true;
    try { await this.doWarmUp(key, bankId, branchId); } finally { this.warming = false; }
  }
  private warming = false;

  private async doWarmUp(key: string, bankId: string, branchId?: string | null): Promise<void> {
    const api = environment.apiUrl;
    const can = (r: string) => this.auth.hasPermission(r, 'read');
    // Paced, and only what this person may read: the warm-up must never use
    // up the per-person request limit that the screen they are on needs.
    const get = async (url: string) => {
      await new Promise((r) => setTimeout(r, 250));
      return firstValueFrom(this.http.get<any>(url)).catch(() => null);
    };
    const urls = [
      can('geography') ? `${api}/geography/countries?activeOnly=true` : null,
      can('master-data') ? `${api}/master-data/document-types?active=true` : null,
      can('custom-fields') ? `${api}/custom-fields/definitions?entityType=CUSTOMER` : null,
      can('account-products') ? `/banks/${bankId}/account-products?activeOnly=true` : null,
      ...(can('master-data') ? ['GENDER', 'MARITAL_STATUS', 'CUSTOMER_CATEGORY', 'OCCUPATION'].map((k) => `/reference-data/${k}`) : []),
    ].filter((u): u is string => !!u);
    for (const u of urls) { if (!this.online()) return; await get(u); }
    // Towns of this branch's own state only (or the bank's), so the address
    // fields fill offline — not every state of the country.
    if (can('geography')) {
      const list = (r: any): any[] => (Array.isArray(r) ? r : Array.isArray(r?.data) ? r.data : []);
      const one = (r: any) => (r?.data ?? r) || {};
      const where = branchId ? one(await get(`/branches/${branchId}`)) : one(await get(`/banks/${bankId}`));
      const stateName = String(where?.state ?? where?.stateName ?? '').trim().toLowerCase();
      const country = String(where?.countryCode ?? where?.country ?? 'IN').slice(0, 2).toUpperCase() || 'IN';
      if (stateName) {
        const states = list(await get(`${api}/geography/countries/${country}/states?activeOnly=true`));
        const mine = states.filter((st) => String(st.name ?? '').trim().toLowerCase() === stateName);
        for (const st of mine) {
          if (!this.online()) return;
          // District → Taluk → Village too, so the whole address cascade fills offline.
          const towns = list(await get(`${api}/geography/states/${st.id}/towns?activeOnly=true`));
          for (const tw of towns.slice(0, 60)) {
            if (!this.online()) return;
            await get(`${api}/geography/towns/${tw.id}/villages?activeOnly=true`);
            const taluks = list(await get(`${api}/geography/towns/${tw.id}/taluks?activeOnly=true`));
            for (const tk of taluks) {
              if (!this.online()) return;
              await get(`${api}/geography/taluks/${tk.id}/villages?activeOnly=true`);
            }
          }
        }
      }
    }
    localStorage.setItem(key, String(Date.now()));
  }

  private async loadBranchReviewCount(): Promise<void> {
    const b = this.base();
    if (!b) return;
    try {
      const r = await firstValueFrom(this.http.get<{ needsReview: number }>(`${b}/offline/entries`, { params: { status: 'NEEDS_REVIEW', limit: 1 } }));
      this.branchReviewCount.set(r.needsReview ?? 0);
    } catch { /* ignore */ }
  }

  async snapshot(): Promise<OfflineSnapshot | null> {
    if (this.snapLoaded) return this.snap;
    try {
      this.snap = await OfflineCrypto.open<OfflineSnapshot>(await OfflineDb.getKv('snapshot'));
      if (this.snap) this.snapshotAt.set(this.snap.takenAt);
    } catch {
      this.snap = null;
    }
    this.snapLoaded = true;
    return this.snap;
  }

  /* ── Saved pages ───────────────────────────────────────────────────── */

  private pathOf(url: string): string {
    const api = environment.apiUrl;
    const i = url.indexOf(api);
    return i >= 0 ? url.slice(i + api.length) : url;
  }

  /** Called by the interceptor for every successful GET while online. */
  async saveResponse(urlWithParams: string, body: unknown): Promise<void> {
    if (body === null || typeof body !== 'object') return;
    const path = this.pathOf(urlWithParams);
    if (NO_SAVE.test(path)) return;
    const me = this.auth.getUserProfile()?.id;
    const p = this.pass();
    if (!me || !p || p.userId !== me) return; // only for people who may work offline
    try {
      const page: SavedPage = { key: `${me}|${path}`, savedAt: new Date().toISOString(), body: await OfflineCrypto.seal(body) };
      await OfflineDb.put('http', page);
      if (++this.savesSinceCheck >= 100) {
        this.savesSinceCheck = 0;
        const n = await OfflineDb.count('http');
        if (n > MAX_SAVED_PAGES) await OfflineDb.dropOldest(n - MAX_SAVED_PAGES + 200);
      }
    } catch { /* storage full or unavailable — offline copy is best effort */ }
  }

  private async savedResponse<T = any>(path: string): Promise<T | null> {
    const p = this.pass();
    if (!p) return null;
    try {
      const page = await OfflineDb.get<SavedPage>('http', `${p.userId}|${path}`);
      return page ? await OfflineCrypto.open<T>(page.body) : null;
    } catch {
      return null;
    }
  }

  /* ── The gateway: every request while offline ──────────────────────── */

  private t(key: string, params?: object): string {
    return this.translate.instant(key, params);
  }

  private ok(req: HttpRequest<any>, body: unknown): HttpResponse<any> {
    return new HttpResponse({
      status: 200, body, url: req.urlWithParams,
      headers: new HttpHeaders({ 'X-Offline': '1' }),
    });
  }

  private refuse(req: HttpRequest<any>, key: string = NEEDS_INTERNET, params?: object): HttpErrorResponse {
    return new HttpErrorResponse({
      status: 503,
      statusText: 'Offline',
      url: req.urlWithParams,
      error: { statusCode: 503, messageCode: key, message: this.t(key, params), offline: true },
    });
  }

  /** What the interceptor calls while offline: never throws anything but an
   *  HttpErrorResponse, so every screen's normal error handling shows it. */
  async answer(req: HttpRequest<any>): Promise<HttpResponse<any>> {
    try {
      return await this.handleOffline(req);
    } catch (e) {
      if (e instanceof HttpErrorResponse) throw e;
      const msg = (e as Error)?.message;
      throw this.refuse(req, msg === 'OFFLINE.PASS_EXPIRED' ? 'OFFLINE.PASS_EXPIRED_SHORT' : 'OFFLINE.NOT_ON_THIS_PC');
    }
  }

  /**
   * Answer `req` without the server. Resolves with a response, or rejects
   * with an HttpErrorResponse the screen shows like any other error.
   */
  private async handleOffline(req: HttpRequest<any>): Promise<HttpResponse<any>> {
    const path = this.pathOf(req.urlWithParams);
    const [route] = path.split('?');
    const b = this.base();
    const canUse = this.canWorkOffline();

    if (req.method === 'GET') {
      if (canUse && b) {
        const answer = await this.answerRead(req, route, b);
        if (answer !== undefined) return this.ok(req, answer);
      }
      const saved = canUse ? await this.savedResponse(path) : null;
      if (saved !== null) return this.ok(req, saved);
      this.missingOnPage.update((n) => n + 1);
      throw this.refuse(req, 'OFFLINE.PAGE_NOT_SAVED');
    }

    if (!canUse || !b) throw this.refuse(req, NEEDS_INTERNET);
    const pass = this.pass()!;

    // Deposit / pigmy collection (CREDIT) — the normal deposit screens.
    let m = route.match(new RegExp(`^${b}/customers/([^/]+)/accounts/([^/]+)/transactions$`));
    if (m && req.method === 'POST') {
      if (req.body?.type !== 'CREDIT') throw this.refuse(req, 'OFFLINE.WITHDRAWAL_NEEDS_INTERNET');
      if (!pass.canDeposit) throw this.refuse(req, NEEDS_INTERNET);
      return this.ok(req, await this.queueDeposit(m[1], m[2], req.body));
    }

    // Loan repayment (the plain "repay" path; settlements need the server).
    m = route.match(/^\/maker-checker\/repay\/([^/]+)$/);
    if (m && req.method === 'PATCH') {
      if (!pass.canRepay) throw this.refuse(req, NEEDS_INTERNET);
      return this.ok(req, await this.queueRepayment(m[1], req.body));
    }

    // New customer.
    if (route === `${b}/customers` && req.method === 'POST') {
      if (!pass.canAddCustomer) throw this.refuse(req, NEEDS_INTERNET);
      return this.ok(req, await this.queueCustomer(req.body));
    }

    // Open an account.
    m = route.match(new RegExp(`^${b}/customers/([^/]+)/accounts$`));
    if (m && req.method === 'POST') {
      if (!pass.canDeposit) throw this.refuse(req, NEEDS_INTERNET);
      return this.ok(req, await this.queueAccount(m[1], req.body));
    }

    throw this.refuse(req, NEEDS_INTERNET);
  }

  /** Reads answered from the branch copy (and entries taken offline), or
   *  `undefined` to fall back to the saved page. */
  private async answerRead(req: HttpRequest<any>, route: string, b: string): Promise<unknown> {
    const snap = await this.snapshot();

    // Customer search / customer list.
    if (route === `${b}/customers` && snap) {
      const q = (req.params.get('search') ?? '').trim().toLowerCase();
      const limit = Number(req.params.get('limit') ?? 20) || 20;
      const offset = Number(req.params.get('offset') ?? 0) || 0;
      const kyc = req.params.get('kycStatus');
      const active = req.params.get('isActive');
      const all = [...this.offlineCustomers(), ...snap.customers.map((c) => this.customerRow(c))]
        .filter((c) => !q || [c.customerNumber, c.firstName, c.middleName, c.lastName, c.phoneNumber, this.localName(c)]
          .some((v) => (v ?? '').toString().toLowerCase().includes(q)))
        .filter((c) => !kyc || c.kycStatus === kyc)
        .filter((c) => active === null || String(c.isActive) === active);
      const data = all.slice(offset, offset + limit);
      return {
        success: true, statusCode: 200, count: data.length, offline: true,
        meta: { total: all.length, limit, offset, hasMore: offset + limit < all.length },
        data,
      };
    }

    // One customer.
    let m = route.match(new RegExp(`^${b}/customers/([^/]+)$`));
    if (m) {
      const id = m[1];
      if (id.startsWith(OFFLINE_ID_PREFIX)) {
        const c = this.offlineCustomers().find((x) => x.id === id);
        return c ? { success: true, data: c } : undefined;
      }
      const saved = await this.savedResponse(this.pathOf(req.urlWithParams));
      if (saved) return saved;
      const c = snap?.customers.find((x) => x.id === id);
      return c ? { success: true, data: this.customerRow(c) } : undefined;
    }

    // A customer's accounts.
    m = route.match(new RegExp(`^${b}/customers/([^/]+)/accounts$`));
    if (m) {
      const cid = m[1];
      const opened = this.offlineAccounts().filter((a) => a.customerId === cid);
      let list: any[] | null = null;
      if (!cid.startsWith(OFFLINE_ID_PREFIX)) {
        const saved: any = await this.savedResponse(this.pathOf(req.urlWithParams));
        list = saved ? (saved.data ?? saved) : null;
        if (!Array.isArray(list)) list = snap ? snap.accounts.filter((a) => a.customerId === cid).map((a) => this.accountRow(a)) : [];
      }
      return [...opened, ...(list ?? [])];
    }

    // The branch's account list (Accounts page). A saved copy of exactly
    // this list wins; otherwise it is built from the saved branch list.
    if (route === `${b}/accounts` && snap) {
      const saved: any = await this.savedResponse(this.pathOf(req.urlWithParams));
      if (saved) return saved;
      const q = (req.params.get('search') ?? '').trim().toLowerCase();
      const type = req.params.get('accountType');
      const status = req.params.get('status');
      const limit = Number(req.params.get('limit') ?? 20) || 20;
      const offset = Number(req.params.get('offset') ?? 0) || 0;
      const people = new Map(snap.customers.map((c) => [c.id, c]));
      const rows = [
        ...this.offlineAccounts(),
        ...snap.accounts.map((a) => {
          const c = people.get(a.customerId);
          return {
            ...this.accountRow(a),
            customer: c ? { id: c.id, firstName: c.firstName, lastName: c.lastName, customerNumber: c.customerNumber } : null,
          };
        }),
      ]
        .filter((a) => !type || a.accountType === type)
        .filter((a) => !status || a.status === status)
        .filter((a) => !q || [a.accountNumber, a.customer?.firstName, a.customer?.lastName, a.customer?.customerNumber]
          .some((v) => (v ?? '').toString().toLowerCase().includes(q)));
      return { success: true, offline: true, total: rows.length, data: rows.slice(offset, offset + limit) };
    }

    // One account opened offline.
    m = route.match(new RegExp(`^${b}/accounts/(${OFFLINE_ID_PREFIX}[^/]+)$`));
    if (m) {
      const a = this.offlineAccounts().find((x) => x.id === m![1]);
      return a ? { success: true, data: a } : undefined;
    }
    return undefined;
  }

  private localName(c: { localizedNames?: Record<string, Record<string, string>> | null }): string {
    const n = c.localizedNames?.[this.translate.currentLang];
    return n ? [n['firstName'], n['middleName'], n['lastName']].filter(Boolean).join(' ') : '';
  }

  private customerRow(c: SnapshotCustomer): any {
    const p = this.pass();
    return {
      ...c,
      bankId: p?.bankId, branchId: p?.branchId,
      branch: { id: p?.branchId, name: p?.branchName },
      isLocked: false,
    };
  }

  private accountRow(a: SnapshotAccount): any {
    return {
      id: a.id, customerId: a.customerId, accountNumber: a.accountNumber, accountType: a.accountType,
      status: a.status, productId: a.productId, openedAt: a.openedAt,
      currentBalance: a.currentBalance, availableBalance: a.availableBalance,
      minimumBalance: a.minimumBalance, maximumBalance: a.maximumBalance, overdraftLimit: a.overdraftLimit,
      currency: 'INR', bankId: this.pass()?.bankId, branchId: this.pass()?.branchId,
    };
  }

  /** Customers added offline that have not been created on the server yet. */
  private offlineCustomers(): any[] {
    return this.mine()
      .filter((e) => e.kind === 'CUSTOMER' && (e.status === 'WAITING' || e.status === 'REVIEW'))
      .map((e) => this.offlineCustomerOf(e));
  }

  private offlineCustomerOf(e: OfflineEntry): any {
    const f = e.payload ?? {};
    const p = this.pass();
    return {
      ...f,
      id: OFFLINE_ID_PREFIX + e.id,
      customerNumber: null,
      kycStatus: 'PENDING',
      isActive: true,
      isBlacklisted: false,
      isLocked: false,
      createdAt: e.takenAt,
      bankId: p?.bankId, branchId: p?.branchId,
      branch: { id: p?.branchId, name: p?.branchName },
      offline: true,
      offlineReceipt: e.provisionalNo,
    };
  }

  /** Accounts opened offline that have not been opened on the server yet. */
  private offlineAccounts(): any[] {
    return this.mine()
      .filter((e) => e.kind === 'ACCOUNT_OPEN' && (e.status === 'WAITING' || e.status === 'REVIEW'))
      .map((e) => this.offlineAccountOf(e));
  }

  private offlineAccountOf(e: OfflineEntry): any {
    const f = e.payload ?? {};
    const paidIn = this.mine()
      .filter((d) => d.kind === 'DEPOSIT' && d.accountRef === e.id && d.status === 'WAITING')
      .reduce((s, d) => s + (d.amount ?? 0), 0);
    const bal = (Number(f['openingDeposit']) || 0) + paidIn;
    return {
      id: OFFLINE_ID_PREFIX + e.id,
      customerId: e.customerId ?? (e.customerRef ? OFFLINE_ID_PREFIX + e.customerRef : null),
      accountNumber: e.provisionalNo,
      accountType: f['accountType'] ?? null,
      productId: f['productId'] ?? null,
      status: 'ACTIVE',
      openedAt: e.takenAt.slice(0, 10),
      currentBalance: bal,
      availableBalance: bal,
      currency: 'INR',
      offline: true,
    };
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

  private async newEntry(fields: Partial<OfflineEntry> & { kind: OfflineEntry['kind']; label: OfflineLabel }): Promise<OfflineEntry> {
    const pass = this.pass();
    if (!pass || !this.passValid(pass)) {
      throw new Error('OFFLINE.PASS_EXPIRED');
    }
    const deviceId = await this.deviceId();
    const entry: OfflineEntry = {
      id: crypto.randomUUID(),
      userId: pass.userId,
      bankId: pass.bankId,
      branchId: pass.branchId,
      accountNumber: null,
      customerName: null,
      amount: null,
      note: null,
      takenAt: new Date().toISOString(),
      provisionalNo: await this.receiptNo(deviceId),
      deviceId,
      status: 'WAITING',
      attempts: 0,
      lastError: null,
      postedFor: null,
      problem: null,
      sentAt: null,
      balanceShown: null,
      balanceAsOf: this.snapshotAt(),
      ...fields,
    };
    await OfflineDb.put('entries', entry);
    this.zone.run(() => {
      this.entries.update((list) => [entry, ...list]);
      this.lastQueued.set(entry);
    });
    return entry;
  }

  private nameOf(c: { firstName?: string; middleName?: string | null; lastName?: string } | null | undefined): string | null {
    if (!c) return null;
    return [c.firstName, c.middleName, c.lastName].filter(Boolean).join(' ').trim() || null;
  }

  private async queueDeposit(customerId: string, accountId: string, body: any) {
    const amount = Math.round(Number(body?.amount) * 100) / 100;
    if (!(amount > 0)) throw new Error('bad amount');
    const snap = await this.snapshot();
    let accountNumber: string | null = null;
    let accountRef: string | null = null;
    let label: OfflineLabel = 'DEPOSIT';
    let name: string | null = null;
    let balance: number | null = null;
    if (accountId.startsWith(OFFLINE_ID_PREFIX)) {
      const open = this.mine().find((e) => OFFLINE_ID_PREFIX + e.id === accountId && e.kind === 'ACCOUNT_OPEN');
      if (!open) throw new Error('unknown offline account');
      accountRef = open.id;
      name = open.customerName;
      if (open.payload?.['accountType'] === 'PIGMY') label = 'PIGMY';
      balance = this.offlineAccountOf(open).availableBalance;
    } else {
      const a = snap?.accounts.find((x) => x.id === accountId);
      if (!a) throw new Error('account not on this PC');
      accountNumber = a.accountNumber;
      name = a.name;
      balance = a.availableBalance;
      if (a.accountType === 'PIGMY') label = 'PIGMY';
    }
    const e = await this.newEntry({
      kind: 'DEPOSIT', label, accountNumber, accountRef, customerName: name, amount,
      note: [body?.note, body?.reference].filter(Boolean).join(' · ').slice(0, 200) || null,
      balanceShown: balance,
    });
    return {
      offline: true, id: e.id, type: 'CREDIT', amount,
      transactionNumber: e.provisionalNo, reference: e.provisionalNo,
      runningBalanceSnapshot: balance !== null ? Math.round((balance + amount) * 100) / 100 : null,
      createdAt: e.takenAt,
    };
  }

  private async queueRepayment(loanId: string, body: any) {
    const amount = Math.round(Number(body?.amount) * 100) / 100;
    if (!(amount > 0)) throw new Error('bad amount');
    const loan = (await this.snapshot())?.loans.find((l) => l.loanId === loanId);
    if (!loan) throw new Error('loan not on this PC');
    const e = await this.newEntry({
      kind: 'LOAN_REPAYMENT', label: 'LOAN_REPAYMENT', accountNumber: loan.accountNumber,
      customerName: loan.name, amount, note: body?.note?.slice(0, 200) || null, balanceShown: loan.due,
    });
    return { offline: true, data: { id: loanId, offline: true, offlineReceipt: e.provisionalNo, amount } };
  }

  private async queueCustomer(body: any) {
    const form = { ...(body ?? {}) };
    // Documents can't be uploaded offline; they are added after it is sent.
    form['documents'] = [];
    const e = await this.newEntry({
      kind: 'CUSTOMER', label: 'CUSTOMER', payload: form, customerName: this.nameOf(form),
    });
    const c = this.offlineCustomerOf(e);
    return { success: true, statusCode: 200, offline: true, data: c, accountsAutoOpened: [], accountsSkipped: [] };
  }

  private async queueAccount(customerId: string, body: any) {
    const form = { ...(body ?? {}) };
    let customerRef: string | null = null;
    let realCustomerId: string | null = null;
    let name: string | null = null;
    if (customerId.startsWith(OFFLINE_ID_PREFIX)) {
      const c = this.mine().find((e) => OFFLINE_ID_PREFIX + e.id === customerId && e.kind === 'CUSTOMER');
      if (!c) throw new Error('unknown offline customer');
      customerRef = c.id;
      name = c.customerName;
    } else {
      realCustomerId = customerId;
      const c = (await this.snapshot())?.customers.find((x) => x.id === customerId);
      name = this.nameOf(c);
    }
    const opening = Number(form['openingDeposit']);
    const e = await this.newEntry({
      kind: 'ACCOUNT_OPEN', label: 'ACCOUNT_OPEN', payload: form,
      customerId: realCustomerId, customerRef, customerName: name,
      amount: Number.isFinite(opening) && opening > 0 ? opening : null,
    });
    const a = this.offlineAccountOf(e);
    return { ...a, data: a };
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
    if (this.syncState() === 'needs-sign-in') this.syncState.set('idle');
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

  private bodyFor(entry: OfflineEntry): { path: string; body: unknown } {
    const common = { deviceId: entry.deviceId, takenAt: entry.takenAt, provisionalNo: entry.provisionalNo };
    switch (entry.kind) {
      case 'CUSTOMER':
        return { path: 'customer', body: { ...common, payload: entry.payload ?? {}, customerName: entry.customerName ?? undefined } };
      case 'ACCOUNT_OPEN':
        return {
          path: 'account',
          body: {
            ...common, payload: entry.payload ?? {}, customerName: entry.customerName ?? undefined,
            customerId: entry.customerId ?? undefined, customerRef: entry.customerRef ?? undefined,
          },
        };
      default:
        return {
          path: entry.kind === 'DEPOSIT' ? 'deposit' : 'repayment',
          body: {
            ...common,
            accountNumber: entry.accountNumber ?? undefined,
            accountRef: entry.accountRef ?? undefined,
            customerName: entry.customerName ?? undefined,
            amount: entry.amount,
            note: entry.note ?? undefined,
          },
        };
    }
  }

  private async send(entry: OfflineEntry): Promise<'POSTED' | 'REVIEW' | 'REFUSED' | 'stop'> {
    const { path, body } = this.bodyFor(entry);
    const url = `${environment.apiUrl}/banks/${entry.bankId}/branches/${entry.branchId}/offline/entries/${path}/${entry.id}`;
    let res: Response;
    try {
      res = await this.authorisedFetch(url, { method: 'PUT', body: JSON.stringify(body) });
    } catch {
      return 'stop';
    }
    if (res.status === 401) { this.syncState.set('needs-sign-in'); return 'stop'; }
    if (res.status === 429 || res.status >= 500) {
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
      entry.result = data.result ?? null;
      if (entry.kind === 'ACCOUNT_OPEN' && data.result?.accountNumber) entry.accountNumber = data.result.accountNumber;
      entry.lastError = null;
      await this.save(entry);
      return entry.status === 'POSTED' ? 'POSTED' : 'REVIEW';
    }
    entry.status = 'REFUSED';
    entry.problem = Array.isArray(data.message) ? data.message.join(' ') : (data.message || `HTTP ${res.status}`);
    await this.save(entry);
    return 'REFUSED';
  }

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
      } catch { /* stays 401 → "sign in again" */ }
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

  private async checkReviewOutcomes(profile: { bankId: string; branchId: string }): Promise<void> {
    const ids = this.entries().filter((e) => e.status === 'REVIEW').map((e) => e.id).slice(0, 200);
    if (!ids.length) return;
    try {
      const url = `${environment.apiUrl}/banks/${profile.bankId}/branches/${profile.branchId}/offline/entries/outcomes`;
      const res = await this.authorisedFetch(url, { method: 'POST', body: JSON.stringify({ ids }) });
      if (!res.ok) return;
      const results: Array<{ id: string; status: string; postedFor: string | null; problem: string | null; result: any }> = await res.json();
      for (const r of results) {
        const e = this.entries().find((x) => x.id === r.id);
        if (!e) continue;
        const next = r.status === 'POSTED' ? 'POSTED' : r.status === 'REJECTED' ? 'REJECTED' : 'REVIEW';
        if (next !== e.status) await this.save({ ...e, status: next, postedFor: r.postedFor, problem: r.problem, result: r.result ?? e.result });
      }
    } catch { /* next time */ }
  }

  /* ── Export ────────────────────────────────────────────────────────── */

  /**
   * Every waiting entry as a printable list — the browser's print dialog
   * saves it as a PDF (to a USB stick), so nothing is lost if this PC dies
   * before it syncs. Works with no internet: built here, not by the API.
   */
  exportPdf(): void {
    const t = (k: string, p?: object) => this.translate.instant(k, p);
    const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
    const pass = this.pass();
    const cols = ['RECEIPT', 'TAKEN_AT', 'TYPE', 'ACCOUNT', 'NAME', 'AMOUNT', 'NOTE', 'STATUS', 'CREATED', 'PROBLEM'];
    const rows = [...this.entries()]
      .sort((a, b) => a.takenAt.localeCompare(b.takenAt))
      .map((e) => [
        e.provisionalNo,
        new Date(e.takenAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }),
        t('OFFLINE.LABEL.' + e.label),
        e.accountNumber, e.customerName,
        e.amount !== null ? '₹' + e.amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '',
        e.note, e.status,
        e.result?.['customerNumber'] ?? e.result?.['accountNumber'] ?? '', e.problem,
      ]);
    const total = this.entries().reduce((sum, e) => sum + (e.amount ?? 0), 0);
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(t('OFFLINE.EXPORT.TITLE'))}</title>
<style>@page{size:A4 landscape;margin:12mm}body{font:11px/1.4 system-ui,sans-serif;color:#111;margin:0}
h1{font-size:15px;margin:0}h2{font-size:12px;font-weight:600;margin:2px 0 4px;color:#444}p{margin:0 0 10px;color:#555}
table{width:100%;border-collapse:collapse}th{background:#1e3a8a;color:#fff;text-align:left;padding:4px 5px;font-size:10px}
td{padding:4px 5px;border-bottom:1px solid #ddd;vertical-align:top}tr:nth-child(even) td{background:#f5f7fb}
td.n,th.n{text-align:right}tfoot td{font-weight:700;border-top:2px solid #1e3a8a}</style></head><body>
<h1>${esc(pass?.bankName ?? '')}</h1><h2>${esc(pass?.branchName ?? '')} · ${esc(t('OFFLINE.EXPORT.TITLE'))}</h2>
<p>${esc(t('OFFLINE.EXPORT.NOTE', { count: rows.length, when: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }), name: pass?.name ?? '' }))}</p>
<table><thead><tr>${cols.map((c) => `<th${c === 'AMOUNT' ? ' class="n"' : ''}>${esc(t('OFFLINE.EXPORT.COL_' + c))}</th>`).join('')}</tr></thead>
<tbody>${rows.map((r) => `<tr>${r.map((v, i) => `<td${i === 5 ? ' class="n"' : ''}>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody>
<tfoot><tr><td colspan="5">${esc(t('OFFLINE.EXPORT.TOTAL'))}</td><td class="n">₹${esc(total.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))}</td><td colspan="4"></td></tr></tfoot></table>
<script>window.onload=function(){window.print()}</script>
</body></html>`;
    const w = window.open('', '_blank', 'width=1100,height=760');
    if (!w) return;
    w.document.open();
    w.document.write(html);
    w.document.close();
  }

  /* ── Receipt ───────────────────────────────────────────────────────── */

  print(e: OfflineEntry): void {
    const t = (k: string, p?: object) => this.translate.instant(k, p);
    const pass = this.pass();
    const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
    const when = new Date(e.takenAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
    const amount = e.amount !== null ? '₹' + e.amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';
    const statusLine = e.status === 'POSTED'
      ? t('OFFLINE.RECEIPT.POSTED', { date: e.postedFor ?? '' })
      : t(e.kind === 'CUSTOMER' || e.kind === 'ACCOUNT_OPEN' ? 'OFFLINE.RECEIPT.PENDING_RECORD' : 'OFFLINE.RECEIPT.PENDING');
    const created = e.result?.['customerNumber'] ?? e.result?.['accountNumber'] ?? null;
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
${e.accountNumber ? `<tr><td>${esc(t('OFFLINE.RECEIPT.ACCOUNT'))}</td><td>${esc(e.accountNumber)}</td></tr>` : ''}
${e.customerName ? `<tr><td>${esc(t('OFFLINE.RECEIPT.NAME'))}</td><td>${esc(e.customerName)}</td></tr>` : ''}
${created ? `<tr><td>${esc(t('OFFLINE.RECEIPT.CREATED_NUMBER'))}</td><td>${esc(created)}</td></tr>` : ''}
<tr><td>${esc(t('OFFLINE.RECEIPT.RECEIVED_BY'))}</td><td>${esc(pass?.name ?? '')}</td></tr>
</table>
${amount ? `<div class="amt">${esc(amount)}</div>` : ''}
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
}
