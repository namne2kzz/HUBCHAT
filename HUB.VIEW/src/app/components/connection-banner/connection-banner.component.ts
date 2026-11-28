import {
  ChangeDetectionStrategy, Component, computed, effect, inject, OnDestroy, signal,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { RealtimeService } from '../../services/realtime.service';
import { ServerHealthService } from '../../core/services/server-health.service';

/** What the banner is currently saying. 'hidden' means everything is fine and nothing is shown. */
type BannerMode = 'hidden' | 'offline' | 'unreachable' | 'reconnecting' | 'restored';

/**
 * Fixed strip at the top of the app for connection trouble (screen spec page 17).
 *
 * Shows "You're offline" with a countdown and a Retry while the browser or the realtime hub is
 * down, then flashes a green "Back online" for two seconds and hides itself. Nothing else in the
 * app has to know about connectivity — anything queued is handled by the composer's send queue.
 *
 * It also covers the case where the network is fine but the API is not answering: without that,
 * a dead backend rendered as "No channels yet.", which reads as an empty account rather than an
 * outage.
 */
@Component({
  selector: 'app-connection-banner',
  standalone: true,
  imports: [],
  templateUrl: './connection-banner.component.html',
  styleUrl: './connection-banner.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConnectionBannerComponent implements OnDestroy {
  private readonly realtime = inject(RealtimeService);
  private readonly health   = inject(ServerHealthService);
  private readonly document = inject(DOCUMENT);

  /** How long the "Back online" confirmation stays up before hiding itself. */
  private static readonly RestoredMs = 2000;

  /** True while the browser itself reports no network. Absent navigator (SSR) counts as online. */
  private readonly browserOffline = signal(this.navigator?.onLine === false);

  /** Seconds until the next automatic reconnect attempt; 0 hides the countdown. */
  protected readonly retryIn = signal(0);

  /** Set while the brief "Back online" confirmation is showing. */
  private readonly restored = signal(false);

  /** What the banner should say right now. */
  protected readonly mode = computed<BannerMode>(() => {
    if (this.browserOffline()) return 'offline';
    // Reachability outranks the hub's state: if HTTP is failing the hub is almost certainly down
    // too, and "can't reach the server" is the more accurate of the two messages.
    if (this.health.unreachable()) return 'unreachable';
    const state = this.realtime.connectionState();
    if (state === 'reconnecting' || state === 'connecting') return 'reconnecting';
    if (this.restored()) return 'restored';
    return 'hidden';
  });

  private countdown: ReturnType<typeof setInterval> | null = null;
  private restoredTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly onOnline = () => { this.browserOffline.set(false); this.realtime.connect(); };
  private readonly onOffline = () => this.browserOffline.set(true);

  private get navigator(): Navigator | undefined {
    return this.document.defaultView?.navigator;
  }

  constructor() {
    this.document.defaultView?.addEventListener('online', this.onOnline);
    this.document.defaultView?.addEventListener('offline', this.onOffline);

    // Flash the confirmation only after real trouble, never on the first successful connect.
    let wasDown = false;
    effect(() => {
      const down = this.browserOffline() || this.health.unreachable()
        || this.realtime.connectionState() === 'reconnecting';
      if (down) { wasDown = true; this.startCountdown(); return; }
      this.stopCountdown();
      if (wasDown && !this.health.unreachable() && this.realtime.connectionState() === 'connected') {
        wasDown = false;
        this.restored.set(true);
        this.restoredTimer = setTimeout(() => this.restored.set(false), ConnectionBannerComponent.RestoredMs);
      }
    });
  }

  /** Counts 5 → 0 while disconnected, so the wait is visible rather than a frozen strip. */
  private startCountdown(): void {
    if (this.countdown) return;
    this.retryIn.set(5);
    this.countdown = setInterval(() => {
      this.retryIn.update(n => (n <= 1 ? 5 : n - 1));
    }, 1000);
  }

  private stopCountdown(): void {
    if (this.countdown) { clearInterval(this.countdown); this.countdown = null; }
    this.retryIn.set(0);
  }

  /**
   * Retries now instead of waiting out the countdown. When the API itself is unreachable this
   * reloads: by then a dozen requests have already failed and their data is simply absent, so
   * reconnecting the hub alone would leave the screen just as empty as before.
   */
  protected retryNow(): void {
    if (this.health.unreachable()) { this.document.defaultView?.location.reload(); return; }
    this.retryIn.set(5);
    this.realtime.connect();
  }

  ngOnDestroy(): void {
    this.stopCountdown();
    if (this.restoredTimer) clearTimeout(this.restoredTimer);
    this.document.defaultView?.removeEventListener('online', this.onOnline);
    this.document.defaultView?.removeEventListener('offline', this.onOffline);
  }
}
