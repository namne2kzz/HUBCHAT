import {
  ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output,
} from '@angular/core';
import { DisplayTimezoneService } from '../../services/display-timezone.service';
import type { NotificationDto } from '../../models/notification.model';

/**
 * How long the card stays before hiding itself.
 *
 * Longer than an ordinary toast: this one carries a time and a decision, and a card that goes
 * before it has been read is the same as no card at all. The countdown pauses while the
 * pointer is on the card, so it cannot vanish mid-read or mid-click, and Dismiss ends it
 * sooner. The notification stays in the bell either way, so nothing is lost when it goes.
 */
const AUTO_HIDE_MS = 12_000;

/**
 * The "your meeting is starting" card, bottom-right.
 *
 * A notification in the bell is easy to miss, and a meeting is time-bound in a way the other
 * kinds are not: once it has started, a badge nobody opened is no use. This sits in front of
 * whatever the person is doing and offers the one action they need.
 *
 * Dismissing it hides the card only — the notification stays in the bell, so dismissing is not
 * the same as marking it read.
 */
@Component({
  selector: 'app-meeting-toast',
  standalone: true,
  imports: [],
  templateUrl: './meeting-toast.component.html',
  styleUrl: './meeting-toast.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MeetingToastComponent {
  private readonly tz = inject(DisplayTimezoneService);

  /** The reminder to show. */
  readonly reminder = input.required<NotificationDto>();

  /** The person wants to join; the host opens the channel's call. */
  readonly join = output<NotificationDto>();
  /** The person dismissed the card. */
  readonly dismissed = output<string>();

  /** Start time in the viewer's own zone, or '' when the reminder carries none. */
  protected readonly startsAt = computed(() => {
    const at = this.reminder().occursAtUtc;
    return at ? this.tz.formatInstant(at) : '';
  });

  /** Only a meeting has somewhere to join; a personal event reminder is just a note. */
  protected readonly canJoin = computed(() => !!this.reminder().channelId);

  /** Paused while the pointer is over the card, so it cannot vanish mid-read or mid-click. */
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    // Restarts whenever a newer reminder replaces the one on screen.
    effect(() => {
      this.reminder();
      this.startTimer();
    });

    inject(DestroyRef).onDestroy(() => this.stopTimer());
  }

  /** Holds the card open while the pointer is on it. */
  protected onEnter(): void {
    this.stopTimer();
  }

  /** Resumes the countdown once the pointer leaves. */
  protected onLeave(): void {
    this.startTimer();
  }

  private startTimer(): void {
    this.stopTimer();
    this.timer = setTimeout(() => this.dismissed.emit(this.reminder().id), AUTO_HIDE_MS);
  }

  private stopTimer(): void {
    if (this.timer !== null) { clearTimeout(this.timer); this.timer = null; }
  }
}
