import { Injectable } from '@angular/core';

/** Gap between rings, matching the cadence of a desk phone. */
const PERIOD_MS = 3000;
/** Length of one ring burst. */
const BURST_MS = 900;
/** Kept well below 1: a ringtone that startles is a ringtone people mute for good. */
const PEAK_GAIN = 0.12;

/**
 * Plays the incoming-call ringtone.
 *
 * Synthesised rather than loaded from a file: two sine tones are a few lines here, where an
 * audio asset would be a download, a cache entry and a licence to check.
 *
 * Browsers block audio until the user has interacted with the page, so a ring can be silent on
 * a tab nobody has touched. That is why the dialog never relies on sound alone.
 */
@Injectable({ providedIn: 'root' })
export class RingtoneService {
  private ctx?: AudioContext;
  private timer?: ReturnType<typeof setInterval>;

  /** Starts ringing until {@link stop} is called. Repeated calls are ignored. */
  start(): void {
    if (this.timer) return;
    this.burst();
    this.timer = setInterval(() => this.burst(), PERIOD_MS);
  }

  /** Stops ringing and releases the audio context. Safe to call when not ringing. */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    void this.ctx?.close().catch(() => { /* already closed */ });
    this.ctx = undefined;
  }

  /** Plays one two-tone burst. */
  private burst(): void {
    try {
      this.ctx ??= new (window.AudioContext
        ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      const ctx = this.ctx;
      // A tab that has never been clicked starts the context suspended.
      void ctx.resume().catch(() => { /* blocked until a gesture */ });

      const now = ctx.currentTime;
      const gain = ctx.createGain();
      gain.connect(ctx.destination);
      // Ramped rather than switched: an abrupt start and stop click audibly.
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(PEAK_GAIN, now + 0.05);
      gain.gain.setValueAtTime(PEAK_GAIN, now + BURST_MS / 1000 - 0.08);
      gain.gain.linearRampToValueAtTime(0, now + BURST_MS / 1000);

      for (const hz of [440, 480]) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = hz;
        osc.connect(gain);
        osc.start(now);
        osc.stop(now + BURST_MS / 1000);
      }
    } catch {
      // No Web Audio, or the context was refused. The dialog still shows.
    }
  }
}
