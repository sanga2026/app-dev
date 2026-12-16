import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, of, tap } from 'rxjs';

export type LicenceState = 'NOT_NEEDED' | 'TRIAL' | 'VALID' | 'EXPIRING' | 'GRACE' | 'EXPIRED';

/** Mirrors GET /deployment/info (api modules/deployment). */
export interface DeploymentInfo {
  mode: 'cloud' | 'on-premise';
  version: string;
  licence: {
    state: LicenceState;
    canSave: boolean;
    saveUntil: string | null;
    daysLeft: number | null;
    licensee: string | null;
    validUntil: string | null;
    maxBranches: number | null;
    activeBranches: number;
  };
  /** A newer version found online, or already uploaded; ready = on the server. */
  update: { latest: string; ready: boolean } | null;
}

/**
 * Cloud or office server, the licence, and whether an update is waiting.
 *
 * Read once after sign-in (and every 30 minutes) so the sidebar can hide the
 * billing pages on an office server, show the System page there, and the
 * licence banner can warn before the licence runs out. Every rule is
 * enforced by the API; this only decides what to show.
 */
@Injectable({ providedIn: 'root' })
export class DeploymentService {
  private http = inject(HttpClient);
  private timer: ReturnType<typeof setInterval> | null = null;

  readonly info = signal<DeploymentInfo | null>(null);
  readonly isOnPremise = computed(() => this.info()?.mode === 'on-premise');
  readonly licence = computed(() => this.info()?.licence ?? null);
  /** False only when the licence (or trial) has ended: viewing still works. */
  readonly canSave = computed(() => this.info()?.licence?.canSave !== false);

  load(): Observable<DeploymentInfo | null> {
    return this.http.get<DeploymentInfo>('/deployment/info').pipe(
      tap((i) => this.info.set(i)),
      catchError(() => of(this.info())), // offline: keep what we knew
    );
  }

  /** Load now and keep it fresh (the licence can be installed from another PC). */
  start(onChange?: () => void): void {
    this.load().subscribe(() => onChange?.());
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => this.load().subscribe(() => onChange?.()), 30 * 60_000);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.info.set(null);
  }
}
