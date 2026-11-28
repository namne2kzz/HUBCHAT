import { inject, Injectable } from '@angular/core';
import { DOCUMENT } from '@angular/common';

/**
 * Keeps `--kb-inset` on <html> equal to the height of the on-screen keyboard, so the composer can
 * sit directly above it instead of being covered by it.
 *
 * On a phone the keyboard shrinks the *visual* viewport but not the layout viewport, so a
 * `position: fixed` / `100dvh` element stays where it was and the keyboard draws over it. The gap
 * between the two viewports is exactly how much is hidden.
 *
 * shortcut: needs VisualViewport (iOS 15+, Chrome Android); older browsers get an inset of 0 and
 * the pre-existing behaviour. Revisit if the support matrix grows to older WebViews.
 */
@Injectable({ providedIn: 'root' })
export class KeyboardInsetService {
  private readonly document = inject(DOCUMENT);
  private started = false;

  /**
   * Starts tracking the keyboard. Safe to call more than once and on the server — it does nothing
   * when there is no VisualViewport.
   */
  start(): void {
    if (this.started) return;
    const vv: VisualViewport | null | undefined = this.document.defaultView?.visualViewport;
    if (!vv) return;
    this.started = true;

    const update = () => {
      // offsetTop matters when the page itself is scrolled up to keep the focused field visible:
      // without it the inset over-reports by that amount and leaves a gap under the composer.
      const innerHeight = this.document.defaultView?.innerHeight ?? 0;
      const hidden = Math.max(0, vv.height ? innerHeight - vv.height - vv.offsetTop : 0);
      this.document.documentElement.style.setProperty('--kb-inset', `${Math.round(hidden)}px`);
    };

    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    update();
  }
}
