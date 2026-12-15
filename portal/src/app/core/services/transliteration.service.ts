import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import {
  canTransliterateTo, hasKnownSpelling, isAlreadyInScript, isLatin, transliterate,
  TransliterableScript,
} from '../../shared/utils/transliterate.util';

/** How one branch captures names — mirrors the API's DataEntryConfig. */
export interface DataEntryConfig {
  /** The script names are kept in besides Latin; 'en' = Latin only. */
  language: 'en' | TransliterableScript;
  /** The branch manager's stored choice. */
  engine: 'OFFLINE' | 'ONLINE_GOOGLE';
  /** Whether the bank permits Google at all. */
  bankAllowsOnline: boolean;
  /** Effective: Google will actually be consulted. */
  online: boolean;
}

/**
 * "I can read Kannada, but I cannot type it."
 *
 * A society working in Kannada wants its member book in Kannada, but the clerk
 * has an English keyboard. This lets them type "Rajesh Kumar" and have
 * ರಾಜೇಶ್ ಕುಮಾರ್ saved alongside it, with the converted text on screen the whole
 * time so nothing is a surprise.
 *
 * WHETHER that happens, and how, is the branch manager's decision, made once
 * for the branch (Branch → General → Data entry) — not a switch on every form,
 * and not tied to the interface language. A branch that keeps its book in
 * Kannada does so whichever clerk is typing and whatever language their screen
 * is in. Forms outside any branch (bank profile, products, roles) store what
 * is typed and never use this.
 *
 * A branch form says which branch it is capturing for with useBranch(); every
 * preview and commit after that follows that branch's setting.
 */
@Injectable({ providedIn: 'root' })
export class TransliterationService {
  private readonly http = inject(HttpClient);

  /** The branch whose record is being typed right now. */
  private readonly branchId = signal<string | null>(null);
  /** Settings already fetched, per branch. */
  private readonly configs = signal<Record<string, DataEntryConfig>>({});
  private readonly requested = new Set<string>();

  /**
   * Point the converter at a branch (or at none, for Latin only). Call it when
   * a branch form opens, and again if the form's branch changes.
   */
  useBranch(branchId: string | null | undefined): void {
    const id = branchId || null;
    this.branchId.set(id);
    if (id && !this.requested.has(id)) {
      this.requested.add(id);
      this.http.get<DataEntryConfig>(`${environment.apiUrl}/transliteration/config`, { params: { branchId: id } })
        .subscribe({
          next: (cfg) => this.configs.update((m) => ({ ...m, [id]: cfg })),
          // Unreadable means Latin only — never guess a script or a consent.
          error: () => this.requested.delete(id),
        });
    }
  }

  /** Forget a branch's cached setting, e.g. right after the manager changed it. */
  invalidate(branchId: string): void {
    this.requested.delete(branchId);
    this.configs.update((m) => { const n = { ...m }; delete n[branchId]; return n; });
    if (this.branchId() === branchId) this.useBranch(branchId);
  }

  /** The current branch's setting, once loaded. */
  get config(): DataEntryConfig | null {
    const id = this.branchId();
    return id ? this.configs()[id] ?? null : null;
  }

  /** The script the current branch keeps names in, or null for Latin only. */
  get script(): TransliterableScript | null {
    const lang = this.config?.language;
    return canTransliterateTo(lang) ? lang : null;
  }

  /** Is the current branch converting at all? */
  get active(): boolean {
    return this.script !== null;
  }

  /**
   * What this text would be saved as. Returns null when there is nothing to
   * show — not active, empty, not Latin, or already in the target script —
   * so a caller can simply hide the preview on null.
   */
  preview(text: string | null | undefined): string | null {
    const script = this.script;
    if (!script || !text) return null;
    const trimmed = String(text).trim();
    if (!trimmed || !isLatin(trimmed) || isAlreadyInScript(trimmed, script)) return null;

    const out = this.render(trimmed, script);
    return out === trimmed ? null : out;
  }

  /**
   * Convert a field, word by word.
   *
   * Word by word rather than whole-field because the two halves of one field
   * can need different treatment: in "Rajesh Annegowda" the first word has a
   * chosen spelling and the second does not, and a whole-field decision would
   * either overrule the first or give up on the second.
   */
  private render(text: string, script: TransliterableScript): string {
    // Reading the signal here is what subscribes an OnPush preview to a later
    // answer; it must be read on EVERY call, hit or miss, or a view that first
    // rendered a cache miss would never learn of the hit.
    this.revision();

    return text
      .split(/(\s+)/)
      .map((word) => {
        if (!word.trim()) return word;
        const offline = transliterate(word, script);

        // A spelling we already know beats a remote guess — and is never sent.
        // Google reads "Road" as ರೋಡ್ and "Sharma" as ಶರ್ಮ; the curated ರಸ್ತೆ
        // and ಶರ್ಮಾ were chosen, and opting into an online service must not
        // quietly undo that. It also keeps the names that do leave down to the
        // ones nothing here could spell.
        if (!this.onlineAllowed() || hasKnownSpelling(word, script)) return offline;

        const key = this.cacheKey(word, script);
        const better = this.online.get(key);
        if (better) return better;
        this.queueLookup(key, word.replace(/[^A-Za-z\s'-]/g, ''), script);
        return offline;
      })
      .join('');
  }

  /**
   * The value to actually store. Unlike preview() this never returns null: if
   * there is nothing to convert it hands back exactly what it was given, so a
   * caller can assign the result unconditionally.
   */
  commit(text: string | null | undefined): string {
    return this.preview(text) ?? (text ?? '');
  }

  // ── The online half ──────────────────────────────────────────────────────
  //
  // A branch may choose Google's reading of a name, which is a trained model
  // and handles unusual names better than any rule — but only if its bank has
  // allowed member names to leave the co-operative at all. Off by default; the
  // server enforces both halves, this is only the client half.
  //
  // The shape here matters as much as the call. Typing must never wait on a
  // network: the offline result is returned IMMEDIATELY and shown, the online
  // reading is fetched in the background, and when a better answer arrives it
  // replaces what is on screen. A slow link, a captive portal or a village
  // branch with no link at all therefore costs nothing — the feature simply
  // stays as good as it was offline.

  /** Cached online readings, keyed by script + the typed text. */
  private readonly online = new Map<string, string>();
  private readonly inFlight = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending: { key: string; text: string; script: TransliterableScript; branchId: string | null } | null = null;

  /**
   * Bumped whenever an online reading lands.
   *
   * Preview components are OnPush and read this signal while rendering, so
   * Angular marks exactly those views dirty when a late answer arrives —
   * without it the better reading would sit in the cache unseen until the next
   * keystroke.
   */
  readonly revision = signal(0);

  /** OFFLINE until the server says otherwise. Never assume consent. */
  private onlineAllowed(): boolean {
    return this.config?.online === true;
  }

  private cacheKey(text: string, script: TransliterableScript): string {
    return `${script}|${text.toLowerCase()}`;
  }

  /**
   * Queue one lookup, replacing any still waiting.
   *
   * Only the latest matters: someone typing "sangappa" produces eight
   * prefixes, and seven of them are words nobody meant. Debouncing keeps the
   * member's half-typed name from being sent anywhere at all.
   */
  private queueLookup(key: string, text: string, script: TransliterableScript): void {
    if (this.online.has(key) || this.inFlight.has(key)) return;
    this.pending = { key, text, script, branchId: this.branchId() };
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.runLookup(), 400);
  }

  private runLookup(): void {
    const job = this.pending;
    this.pending = null;
    this.timer = null;
    if (!job || this.online.has(job.key) || this.inFlight.has(job.key)) return;

    this.inFlight.add(job.key);
    this.http.post<{ text: string | null }>(
      `${environment.apiUrl}/transliteration/suggest`,
      { text: job.text, script: job.script, ...(job.branchId ? { branchId: job.branchId } : {}) },
    ).subscribe({
      next: (res) => {
        this.inFlight.delete(job.key);
        if (res?.text) {
          this.online.set(job.key, res.text);
          this.revision.update((n) => n + 1);
        }
      },
      // Offline, rate-limited, or the branch/bank turned Google off since
      // the page loaded. The offline reading is already on screen.
      error: () => { this.inFlight.delete(job.key); },
    });
  }
}
