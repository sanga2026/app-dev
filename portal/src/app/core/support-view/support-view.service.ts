import { Injectable, Injector, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

/** Saved on this PC while a platform user works inside one bank under a
 * request the bank approved ("support view"). Every API call then carries
 * the request id (see apiInterceptor); the API answers as that bank,
 * read-only, and records every page opened for the bank to see. */
export interface SupportViewState {
  grantId: string;
  bankId: string;
  bankName: string;
  branchId: string | null;
  branchName: string | null;
  scope: 'READ_ONLY' | 'READ_WRITE';
  resources: string[];
  expiresAt: string;
  ticketReference: string | null;
  /** The platform user's own profile, put back on leaving. */
  platformProfile: any;
}

export const SUPPORT_VIEW_KEY = 'supportView';
export const SUPPORT_VIEW_HEADER = 'X-Support-Grant';
const ENDED_NOTE_KEY = 'supportViewEnded';

/** Calls that must go as the platform user even in support view. */
const PLATFORM_CALLS = /\/support-access\/(mine(\/history)?|[0-9a-f-]{36}\/(enter|exit|activity))(\?|$)|\/auth\/(login|logout|refresh)/;

/** The request id to send with one API call, or null — a plain function so
 * the HTTP interceptor can use it without needing HttpClient (which would
 * be a loop: HttpClient → interceptor → this service → HttpClient). */
export function supportViewGrantFor(url: string): string | null {
  try {
    const s = JSON.parse(localStorage.getItem(SUPPORT_VIEW_KEY) || 'null');
    if (!s?.grantId || PLATFORM_CALLS.test(url)) return null;
    return s.grantId;
  } catch {
    return null;
  }
}

@Injectable({ providedIn: 'root' })
export class SupportViewService {
  private injector = inject(Injector);
  private get http(): HttpClient {
    return this.injector.get(HttpClient);
  }
  private checking: Promise<void> | null = null;
  private timer: any = null;

  get state(): SupportViewState | null {
    try {
      const s = JSON.parse(localStorage.getItem(SUPPORT_VIEW_KEY) || 'null');
      return s?.grantId ? (s as SupportViewState) : null;
    } catch {
      return null;
    }
  }

  get active(): boolean {
    return !!this.state;
  }


  /** Open the bank's own screens under an approved request. The page
   * reloads so every screen starts fresh as that bank. */
  async enter(grantId: string): Promise<void> {
    const res: any = await firstValueFrom(
      this.http.post(`${environment.apiUrl}/support-access/${grantId}/enter`, {}),
    );
    const g = res?.data ?? res;
    const platformProfile = JSON.parse(localStorage.getItem('auth_user') || 'null');
    const state: SupportViewState = {
      grantId: g.id,
      bankId: g.bankId,
      bankName: g.bank?.name ?? '',
      branchId: g.branchId ?? null,
      branchName: g.branch?.name ?? null,
      scope: g.scope,
      resources: g.resources ?? [],
      expiresAt: g.expiresAt,
      ticketReference: g.ticketReference ?? null,
      platformProfile,
    };
    localStorage.setItem(SUPPORT_VIEW_KEY, JSON.stringify(state));
    // The bank's profile (read-only permissions, this bank) for the menu.
    const me: any = await firstValueFrom(
      this.http.get(`${environment.apiUrl}/auth/me`, { headers: { [SUPPORT_VIEW_HEADER]: g.id } }),
    ).catch(() => null);
    if (!me?.user) {
      localStorage.removeItem(SUPPORT_VIEW_KEY);
      throw new Error('enter failed');
    }
    localStorage.setItem('auth_user', JSON.stringify({ ...(platformProfile || {}), ...me.user }));
    window.location.assign('/dashboard');
  }

  /** Back to the platform. `reason` says why it ended when the platform
   * user did not choose to leave (shown once on the requests page). */
  async exit(reason?: 'ENDED' | 'EXPIRED'): Promise<void> {
    const s = this.state;
    if (!s) return;
    if (!reason) {
      await firstValueFrom(
        this.http.post(`${environment.apiUrl}/support-access/${s.grantId}/exit`, {}),
      ).catch(() => undefined);
    }
    localStorage.removeItem(SUPPORT_VIEW_KEY);
    if (s.platformProfile) localStorage.setItem('auth_user', JSON.stringify(s.platformProfile));
    if (reason) sessionStorage.setItem(ENDED_NOTE_KEY, reason);
    window.location.assign('/support-access/mine');
  }

  /** Shown once after support view ended by itself. */
  takeEndedNote(): 'ENDED' | 'EXPIRED' | null {
    const v = sessionStorage.getItem(ENDED_NOTE_KEY) as 'ENDED' | 'EXPIRED' | null;
    sessionStorage.removeItem(ENDED_NOTE_KEY);
    return v;
  }

  /** After a refused call: is the request still active? If the bank ended
   * it (or it ran out), leave support view. */
  verify(): Promise<void> {
    if (!this.active) return Promise.resolve();
    if (this.checking) return this.checking;
    this.checking = (async () => {
      const s = this.state!;
      if (new Date(s.expiresAt).getTime() <= Date.now()) {
        await this.exit('EXPIRED');
        return;
      }
      const res: any = await firstValueFrom(
        this.http.get(`${environment.apiUrl}/support-access/mine`),
      ).catch(() => null);
      const list: any[] = res?.data ?? res ?? [];
      if (res && !list.some((g) => g.id === s.grantId)) await this.exit('ENDED');
    })().finally(() => {
      setTimeout(() => (this.checking = null), 5000);
    });
    return this.checking;
  }

  /** Leaves support view by itself when the approved time runs out. */
  startTimer(): void {
    clearInterval(this.timer);
    if (!this.active) return;
    this.timer = setInterval(() => {
      const s = this.state;
      if (!s) return clearInterval(this.timer);
      if (new Date(s.expiresAt).getTime() <= Date.now()) {
        clearInterval(this.timer);
        void this.exit('EXPIRED');
      }
    }, 15_000);
  }

  activity(grantId: string, params: { limit?: number; offset?: number; kind?: string } = {}): Observable<any> {
    const q: any = {};
    if (params.limit) q.limit = String(params.limit);
    if (params.offset) q.offset = String(params.offset);
    if (params.kind) q.kind = params.kind;
    return this.http.get(`${environment.apiUrl}/support-access/${grantId}/activity`, { params: q });
  }
}
