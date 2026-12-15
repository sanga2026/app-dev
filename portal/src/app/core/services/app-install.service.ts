import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { filter } from 'rxjs';

/** Chrome / Edge's install prompt event — not in the DOM typings yet. */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
 * The portal as an installable app (Chrome / Edge "Install Banking OS").
 *
 * - Install: the browser fires `beforeinstallprompt` when the site qualifies
 *   (manifest + service worker + HTTPS). We hold on to it so the header and
 *   the sign-in page can offer an "Install app" button; Chrome's own install
 *   icon in the address bar keeps working too.
 * - Updates: the service worker keeps the app's own files on the PC so it
 *   opens fast on a slow line. When a new version is deployed it downloads
 *   in the background and `updateReady` turns on; the user chooses when to
 *   reload, so nobody loses a half-filled form.
 *
 * Only the app's code, styles, icons and translations are cached — never an
 * API response or a document (see ngsw-config.json: no dataGroups, and
 * /api is excluded from navigation handling).
 */
@Injectable({ providedIn: 'root' })
export class AppInstallService {
  private readonly swUpdate = inject(SwUpdate);
  private readonly destroyRef = inject(DestroyRef);
  private deferredPrompt: BeforeInstallPromptEvent | null = null;

  /** The browser will show its install dialog if asked. */
  readonly canInstall = signal(false);
  /** Running as the installed app (its own window), not in a browser tab. */
  readonly runningInstalled = signal(false);
  /** A newer version has been downloaded and is waiting for a reload. */
  readonly updateReady = signal(false);

  constructor() {
    if (typeof window === 'undefined') return;

    const standalone = window.matchMedia('(display-mode: standalone)');
    this.runningInstalled.set(standalone.matches);
    const onMode = (e: MediaQueryListEvent) => this.runningInstalled.set(e.matches);
    standalone.addEventListener('change', onMode);

    const onPrompt = (e: Event) => {
      e.preventDefault(); // keep it for our own button instead of the mini-bar
      this.deferredPrompt = e as BeforeInstallPromptEvent;
      this.canInstall.set(true);
    };
    const onInstalled = () => {
      this.deferredPrompt = null;
      this.canInstall.set(false);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);

    this.destroyRef.onDestroy(() => {
      standalone.removeEventListener('change', onMode);
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    });

    this.watchForUpdates();
  }

  /** Opens the browser's install dialog. Resolves true if the user installed. */
  async install(): Promise<boolean> {
    const prompt = this.deferredPrompt;
    if (!prompt) return false;
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    // A prompt event can be used once; the browser fires a fresh one later
    // if the user dismissed it.
    this.deferredPrompt = null;
    this.canInstall.set(false);
    return outcome === 'accepted';
  }

  /** Switch to the downloaded version. */
  async applyUpdate(): Promise<void> {
    try {
      await this.swUpdate.activateUpdate();
    } finally {
      document.location.reload();
    }
  }

  private watchForUpdates(): void {
    if (!this.swUpdate.isEnabled) return; // dev server, or browser without SW

    const sub = this.swUpdate.versionUpdates
      .pipe(filter((e): e is VersionReadyEvent => e.type === 'VERSION_READY'))
      .subscribe(() => this.updateReady.set(true));

    // The cached copy is broken beyond repair (e.g. files deleted from the
    // server mid-update). Reloading fetches everything fresh.
    const broken = this.swUpdate.unrecoverable.subscribe(() => document.location.reload());

    // Branch PCs stay open all day: look for a new version every 30 minutes
    // and whenever the window comes back into view.
    const check = () => {
      if (document.visibilityState === 'visible') this.swUpdate.checkForUpdate().catch(() => undefined);
    };
    const timer = window.setInterval(check, 30 * 60 * 1000);
    document.addEventListener('visibilitychange', check);

    this.destroyRef.onDestroy(() => {
      sub.unsubscribe();
      broken.unsubscribe();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    });
  }
}
