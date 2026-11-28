import { Injectable, computed, signal } from '@angular/core';

/**
 * Tracks whether the API is answering, so the connection banner can say "can't reach the server"
 * instead of the app silently rendering as if the account were empty (screen spec page 17).
 *
 * Fed by {@link errorInterceptor}. A single failure is not news — a request can lose a race with a
 * deploy, or a presigned URL can expire — so the banner only appears once several in a row have
 * failed, and clears on the first success.
 */
@Injectable({ providedIn: 'root' })
export class ServerHealthService {
  /**
   * Consecutive failures before the banner appears. Three, because the app fires several requests
   * on load (channels, settings, memberships): one failing is noise, all of them failing is an
   * outage, and three is reached within that first burst rather than after a second round-trip.
   */
  static readonly FailureThreshold = 3;

  private readonly failures = signal(0);

  /** True once the API has failed {@link FailureThreshold} times in a row with no success between. */
  readonly unreachable = computed(() => this.failures() >= ServerHealthService.FailureThreshold);

  /** Records a request that never produced a usable response (5xx, or no response at all). */
  recordFailure(): void {
    this.failures.update(n => n + 1);
  }

  /** Records a request that succeeded, which clears the outage. */
  recordSuccess(): void {
    if (this.failures() !== 0) this.failures.set(0);
  }
}
