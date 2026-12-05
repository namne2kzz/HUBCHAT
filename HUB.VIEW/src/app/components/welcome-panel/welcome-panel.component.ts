import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { ChannelDto, ChannelType } from '../../models/channel.model';
import { NotificationDto, NotificationType } from '../../models/notification.model';
import { ChannelService } from '../../services/channel.service';
import { NotificationService } from '../../services/notification.service';
import { DisplayTimezoneService } from '../../services/display-timezone.service';
import { isGeneratedGroupName } from '../../utils/group-name.util';

/**
 * What the chat area shows when no channel is open (screen spec page 1).
 *
 * The previous "No channel selected" was a dead end. This is a starting point instead: what needs
 * attention (mentions, unread channels, the next event), the channels you were last in, and one
 * clear way forward.
 */
@Component({
  selector: 'app-welcome-panel',
  standalone: true,
  imports: [],
  templateUrl: './welcome-panel.component.html',
  styleUrl: './welcome-panel.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WelcomePanelComponent {
  private readonly channelSvc = inject(ChannelService);
  private readonly notifSvc   = inject(NotificationService);
  private readonly tz         = inject(DisplayTimezoneService);

  /** The viewer's display name, for the greeting. */
  readonly userName = input<string>('');
  /** Unread count per channel id, from the shell. */
  readonly unreadMap = input<Record<string, number>>({});

  /** Emits the channel id to open. */
  readonly openChannel = output<string>();
  /** Emits when the viewer wants to start a new message. */
  readonly newMessage = output<void>();
  /** Emits when the viewer wants to create a channel. */
  readonly createChannel = output<void>();

  readonly ChannelType = ChannelType;

  /** Unread mentions — the first thing worth acting on. */
  protected readonly mentions = computed(() =>
    this.notifSvc.notifications().filter(n => !n.isRead && n.type === NotificationType.Mention));

  /** Channels with something unread, so "what did I miss" has an answer. */
  protected readonly unreadChannels = computed(() => {
    const unread = this.unreadMap();
    return (this.channelSvc.channelsCache() ?? [])
      .filter(c => (unread[c.id] ?? 0) > 0)
      .sort((a, b) => (unread[b.id] ?? 0) - (unread[a.id] ?? 0));
  });

  /** The next reminder, if one is coming up. */
  protected readonly nextEvent = computed<NotificationDto | null>(() => {
    const now = Date.now();
    return this.notifSvc.notifications()
      .filter(n => n.type === NotificationType.EventReminder && n.occursAtUtc
                && Date.parse(n.occursAtUtc) > now)
      .sort((a, b) => Date.parse(a.occursAtUtc!) - Date.parse(b.occursAtUtc!))[0] ?? null;
  });

  /** Channels visited most recently, so getting back to context costs one click. */
  protected readonly recent = computed<ChannelDto[]>(() => {
    const cache = this.channelSvc.channelsCache() ?? [];
    return this.channelSvc.recentChannelIds()
      .map(id => cache.find(c => c.id === id))
      .filter((c): c is ChannelDto => !!c);
  });

  /**
   * True for a brand-new account with nothing to summarise — it gets a checklist instead of an
   * empty summary, which would otherwise read as a broken page (spec page 1, note 5).
   */
  protected readonly isFirstRun = computed(() => (this.channelSvc.channelsCache() ?? []).length === 0);

  /** True when there is nothing needing attention, so the summary cards can be skipped. */
  protected readonly allCaughtUp = computed(() =>
    this.mentions().length === 0 && this.unreadChannels().length === 0 && !this.nextEvent());

  /** Total unread messages across every channel. */
  protected readonly totalUnread = computed(() =>
    Object.values(this.unreadMap()).reduce((sum, n) => sum + n, 0));

  /** Today's date as a heading ("Tuesday, Nov 24"). */
  protected today(): string {
    return new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  }

  /**
   * The next event's start, in the viewer's own timezone.
   * @returns e.g. "Tomorrow 14:00", or '' when there is no upcoming event.
   */
  protected nextEventWhen(): string {
    const at = this.nextEvent()?.occursAtUtc;
    return at ? this.tz.formatInstant(at) : '';
  }

  /**
   * Display label for a channel row — the partner's name for a DM, else "#name".
   * @param ch The channel.
   * @returns The label to show.
   */
  protected channelLabel(ch: ChannelDto): string {
    // An unnamed group would otherwise print its "gdm-{hash}" placeholder here.
    if (ch.type === ChannelType.GroupDm) {
      return isGeneratedGroupName(ch.name) ? 'Group message' : ch.name;
    }
    return ch.type === ChannelType.Dm ? ch.name.replace(/^dm-/, '') : `#${ch.name}`;
  }

  /** Opens the channel a mention points at. @param n The mention notification. */
  protected openMention(n: NotificationDto): void {
    if (n.channelId) this.openChannel.emit(n.channelId);
  }
}
