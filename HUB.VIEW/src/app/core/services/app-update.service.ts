import { ApplicationRef, inject, Injectable } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { first } from 'rxjs/operators';
import { ToastService } from './toast.service';

/** How often to ask the server whether a new build exists. */
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

/** Quiet gap between a toast closing and the next offer, when the first was ignored. */
const REMIND_AFTER_MS = 60 * 1000;

/**
 * Offers the user a reload when the service worker has fetched a newer build.
 *
 * The toast self-dismisses after 4s, which is easy to miss mid-conversation, so the offer
 * repeats until it is taken. Nothing reloads on its own: losing a half-typed message to a
 * surprise refresh is worse than running yesterday's build for another minute.
 */
@Injectable({ providedIn: 'root' })
export class AppUpdateService {
  private readonly updates = inject(SwUpdate);
  private readonly toasts = inject(ToastService);
  private readonly appRef = inject(ApplicationRef);

  private offering = false;
  private accepted = false;

  /** Starts polling for new versions. Does nothing when the service worker is disabled. */
  start(): void {
    if (!this.updates.isEnabled) return;

    this.updates.versionUpdates.subscribe(e => {
      if (e.type === 'VERSION_READY') this.offerReload();
      // A corrupted cache cannot be repaired from here; a full reload refetches everything.
      if (e.type === 'VERSION_INSTALLATION_FAILED') this.reload();
    });

    // Polling before the app settles competes with the initial render for bandwidth.
    this.appRef.isStable.pipe(first(stable => stable)).subscribe(() => {
      void this.updates.checkForUpdate();
      setInterval(() => void this.updates.checkForUpdate(), CHECK_EVERY_MS);
    });
  }

  /** Reloads the page. Overridden in tests, which cannot survive a real reload. */
  protected reload(): void {
    location.reload();
  }

  private offerReload(): void {
    if (this.offering || this.accepted) return;
    this.offering = true;

    this.toasts.show('A new version is available.', 'Reload', () => {
      this.accepted = true;
      // activateUpdate() swaps the cache; the reload then serves the new build.
      void this.updates.activateUpdate().then(() => this.reload());
    });

    // Measured from when the toast closes, not when it opens: timing it from the open would
    // start the next offer while this one is still up, and the user would see it flash past.
    setTimeout(() => {
      this.offering = false;
      this.offerReload();
    }, ToastService.DurationMs + REMIND_AFTER_MS);
  }
}
