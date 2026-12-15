import { Injectable, PLATFORM_ID, inject, NgZone } from '@angular/core'; // 🚀 Import NgZone
import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, Subscription, timer, of } from 'rxjs';
import { catchError, map, timeout } from 'rxjs/operators';
import { environment } from '../../../environments/environment';

/**
 * `navigator.onLine` only reflects whether the device's network adapter
 * (Wi-Fi/LAN/cellular radio) is associated with *something* — it says
 * nothing about whether the API server is actually reachable. On a rural
 * branch's flaky mobile hotspot this produces both false negatives (a brief
 * Wi-Fi hiccup reports "offline" for a second even though the link recovers
 * immediately) and false positives (associated to a hotspot with no real
 * upstream data, browser still reports "online" while every API call times
 * out with a generic error instead of the offline modal explaining why).
 *
 * This service now treats `navigator.onLine` only as a cheap first signal
 * (no point probing the server when the adapter itself is down) and
 * confirms real reachability with a lightweight unauthenticated GET
 * against the API's own /health route (see AppController.getHealth —
 * already exists for load-balancer checks, so this is the same contract,
 * not new server surface). It probes periodically so it also recovers on
 * its own once the server is reachable again, without waiting for a
 * browser 'online' event that may never fire (e.g. the adapter stayed
 * "online" throughout; only the upstream link was down).
 */
@Injectable({
  providedIn: 'root',
})
export class NetworkService {
  private platformId = inject(PLATFORM_ID);
  private ngZone = inject(NgZone); // 🚀 Inject NgZone
  private http = inject(HttpClient);

  /** How often to re-check real server reachability while in either state.
   *  Kept short enough that a branch with intermittent connectivity
   *  recovers within a few seconds of the link actually coming back,
   *  without hammering the server. */
  private static readonly PROBE_INTERVAL_MS = 5_000;
  /** A rural/satellite link can have high latency without being truly
   *  down — give the probe real room before calling it a failure, rather
   *  than flapping the whole app offline on a single slow round-trip. */
  private static readonly PROBE_TIMEOUT_MS = 8_000;

  private isOnlineSubject = new BehaviorSubject<boolean>(
    isPlatformBrowser(this.platformId) ? navigator.onLine : true,
  );

  public isOnline$: Observable<boolean> = this.isOnlineSubject.asObservable();

  private probeSub?: Subscription;

  constructor() {
    if (isPlatformBrowser(this.platformId)) {
      this.monitorNetwork();
      this.startProbing();
    }
  }

  private monitorNetwork() {
    // The adapter-level events still matter as an immediate signal:
    // 'offline' lets us short-circuit straight to offline without waiting
    // for the next probe tick (no point probing a server over a radio
    // that's just gone down), and 'online' triggers an immediate probe
    // instead of waiting out the full interval.
    window.addEventListener('offline', () => {
      this.ngZone.run(() => {
        this.isOnlineSubject.next(false);
        console.error('🚫 Network adapter reports offline');
      });
    });

    window.addEventListener('online', () => {
      this.ngZone.run(() => this.probeNow());
    });
  }

  private startProbing() {
    // Re-probe on a steady interval regardless of adapter events — covers
    // the "associated to Wi-Fi/hotspot with no real upstream" case the
    // browser's own online/offline events never report at all.
    this.probeSub = timer(0, NetworkService.PROBE_INTERVAL_MS).subscribe(() => this.probeNow());
  }

  private probeNow() {
    // Skip the network round-trip entirely when the adapter itself is
    // down — it would just time out every time.
    if (!navigator.onLine) {
      if (this.isOnlineSubject.value) {
        this.ngZone.run(() => this.isOnlineSubject.next(false));
      }
      return;
    }

    this.http.get(`${environment.apiUrl}/health`, { responseType: 'text' }).pipe(
      timeout(NetworkService.PROBE_TIMEOUT_MS),
      map(() => true),
      catchError(() => of(false)),
    ).subscribe((reachable) => {
      this.ngZone.run(() => {
        if (reachable !== this.isOnlineSubject.value) {
          if (reachable) {
            console.log('🌐 Connection restored (server reachable)');
          } else {
            console.error('🚫 Server unreachable');
          }
          this.isOnlineSubject.next(reachable);
        }
      });
    });
  }

  get isOnline(): boolean {
    return this.isOnlineSubject.value;
  }

  /** Lets the offline modal's "Retry now" trigger an out-of-band check
   *  instead of waiting for the next interval tick. */
  public checkNow(): void {
    this.probeNow();
  }
}
