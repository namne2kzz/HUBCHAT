import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NotificationService } from '../../services/notification.service';
import { RealtimeService } from '../../services/realtime.service';
import { ChannelService } from '../../services/channel.service';
import { NotificationDto, NotificationType } from '../../models/notification.model';
import { DisplayTimezoneService } from '../../services/display-timezone.service';
import { stripBakedUtc } from '../../utils/reminder-preview.util';

/** Which kinds the Activity list is narrowed to. */
type ActivityFilter = 'all' | 'mentions' | 'reminders' | 'unread';

/** One time bucket ("Today", "Earlier this week", "October") and its rows. */
interface ActivityGroup {
  label: string;
  items: NotificationDto[];
}

@Component({
  selector: 'app-notifications-page',
  standalone: true,
  imports: [],
  templateUrl: './notifications-page.component.html',
  styleUrl: './notifications-page.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotificationsPageComponent implements OnInit {
  protected readonly notifSvc = inject(NotificationService);
  private readonly realtime   = inject(RealtimeService);
  private readonly channelSvc = inject(ChannelService);
  private readonly router     = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  /** Viewer's display timezone, read from DASHBOARD. */
  protected readonly tz       = inject(DisplayTimezoneService);

  /** Reads from the shared service signal — in sync with the sub-sidebar panel. */
  protected readonly notifications = this.notifSvc.notifications;
  protected readonly loading       = signal(false);

  /** Which kinds the list is narrowed to (spec page 6, note 2). */
  protected readonly filter = signal<ActivityFilter>('all');

  readonly NotificationType = NotificationType;

  /** Count per filter, shown on each chip. */
  protected readonly counts = computed(() => {
    const all = this.notifications();
    return {
      all:       all.length,
      mentions:  all.filter(n => n.type === NotificationType.Mention).length,
      reminders: all.filter(n => n.type === NotificationType.EventReminder).length,
      unread:    all.filter(n => !n.isRead).length,
    };
  });

  /** Notifications matching the active filter, newest first. */
  private readonly filtered = computed(() => {
    const all = [...this.notifications()].sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );
    switch (this.filter()) {
      case 'mentions':  return all.filter(n => n.type === NotificationType.Mention);
      case 'reminders': return all.filter(n => n.type === NotificationType.EventReminder);
      case 'unread':    return all.filter(n => !n.isRead);
      default:          return all;
    }
  });

  /**
   * The list split into Today / Earlier this week / month buckets (spec page 6, note 3), so a busy
   * week does not read as one undifferentiated column.
   */
  protected readonly groups = computed<ActivityGroup[]>(() => {
    const out: ActivityGroup[] = [];
    for (const n of this.filtered()) {
      const label = this.bucketLabel(n.createdAt);
      const last = out.at(-1);
      if (last?.label === label) last.items.push(n);
      else out.push({ label, items: [n] });
    }
    return out;
  });

  /** Bucket a notification belongs to: "Today", "Earlier this week", or a month name. */
  private bucketLabel(iso: string): string {
    const d = new Date(iso);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return 'Today';

    const weekAgo = new Date(now);
    weekAgo.setDate(now.getDate() - 7);
    if (d >= weekAgo) return 'Earlier this week';

    return d.toLocaleDateString(undefined, { month: 'long', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  }

  /**
   * Relative age for a row ("2h ago"), which the exact time sits beside.
   * @param iso The instant.
   * @returns A short relative label.
   */
  protected relative(iso: string): string {
    const mins = Math.round((Date.now() - Date.parse(iso)) / 60_000);
    if (mins < 1)   return 'just now';
    if (mins < 60)  return `${mins}m ago`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.round(hours / 24);
    return days === 1 ? 'yesterday' : `${days}d ago`;
  }

  /**
   * A notification's body: the preview, plus the event time in the viewer's timezone when the
   * notification is about a moment (a reminder).
   * @param n The notification.
   * @returns Text to show as the preview line.
   */
  protected notifPreview(n: NotificationDto): string {
    // Older rows baked the UTC time into the preview; strip it so the time is shown once,
    // in the viewer's own zone.
    const text = stripBakedUtc(n.preview);
    if (!n.occursAtUtc) return text;
    return `${text} · ${this.tz.formatInstant(n.occursAtUtc)}`;
  }

  ngOnInit(): void {
    this.tz.load();
    if (this.notifications().length === 0) {
      this.loading.set(true);
      this.notifSvc.list().subscribe({
        next: () => this.loading.set(false),
        error: () => this.loading.set(false),
      });
    }
    this.subscribeRealtime();
  }

  /** Human label for a notification type. @param type Notification type. */
  protected typeLabel(type: NotificationType): string {
    switch (type) {
      case NotificationType.Mention:       return 'Mention';
      case NotificationType.DirectMessage: return 'Direct message';
      default:                             return 'System';
    }
  }

  /**
   * Marks a notification read and navigates to its channel if linked.
   * @param n Notification to open.
   */
  protected open(n: { id: string; isRead: boolean; channelId: string | null }): void {
    if (!n.isRead) {
      this.notifSvc.markRead(n.id).subscribe();
      this.notifSvc.markReadLocally(n.id);
    }
    if (n.channelId) {
      const ch = this.channelSvc.findById(n.channelId);
      const alias = this.router.url.split('/').filter(Boolean)[0] ?? '';
      this.router.navigate(['/', alias, 'channels', ch?.slug ?? n.channelId]);
    }
  }

  /**
   * Hides a reminder for ten minutes. The row goes immediately — waiting for the server would
   * leave the thing you just dismissed sitting there.
   * @param n The reminder to snooze.
   */
  protected snooze(n: NotificationDto): void {
    this.notifSvc.removeLocally(n.id);
    this.notifSvc.snooze(n.id, 10).subscribe({
      error: () => this.notifSvc.list().subscribe(), // put it back if the server refused
    });
  }

  /** Marks all notifications as read. */
  protected markAllRead(): void {
    this.notifSvc.markAllRead().subscribe();
    this.notifSvc.markAllReadLocally();
  }

  private subscribeRealtime(): void {
    this.realtime.notificationReceived$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(e => this.notifSvc.onRealtimeReceived(e.notification));
  }
}
