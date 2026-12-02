import { DestroyRef, Directive, ElementRef, effect, inject, input } from '@angular/core';
import type { Track } from 'livekit-client';

/**
 * Attaches a LiveKit video track to the `<video>` element it sits on.
 *
 * The SDK owns the wiring: `attach(el)` points the element at the track's stream and
 * `detach(el)` releases it. Doing it through a directive keeps the service free of DOM
 * handling and lets the tile decide where the picture goes.
 */
@Directive({
  selector: 'video[appVideoTrack]',
  standalone: true,
})
export class VideoTrackDirective {
  private readonly el = inject<ElementRef<HTMLVideoElement>>(ElementRef);

  /** Track to show, or null/undefined to show nothing. */
  readonly appVideoTrack = input<Track | null | undefined>();

  constructor() {
    let attached: Track | null = null;

    effect(() => {
      const track = this.appVideoTrack() ?? null;

      // Re-attaching the same track restarts playback and makes the picture blink, so only a
      // genuine change touches the element.
      if (track === attached) return;

      attached?.detach(this.el.nativeElement);
      track?.attach(this.el.nativeElement);
      attached = track;
    });

    // Detaching belongs to teardown, not to every re-run of the effect above.
    inject(DestroyRef).onDestroy(() => {
      attached?.detach(this.el.nativeElement);
      attached = null;
    });
  }
}
