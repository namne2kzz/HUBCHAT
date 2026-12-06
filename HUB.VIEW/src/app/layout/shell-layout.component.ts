import {
  ChangeDetectionStrategy, Component, computed, DestroyRef, effect, ElementRef, inject, Injector,
  OnInit, signal, viewChild,
} from '@angular/core';
import { DatePipe,DOCUMENT, NgClass } from '@angular/common';
import { MessageService } from '../services/message.service';
import { SendQueueService } from '../core/services/send-queue.service';
import { Router, RouterOutlet } from '@angular/router';
import { catchError, forkJoin, of } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService } from '../services/auth.service';
import { ChannelService } from '../services/channel.service';
import { DirectoryService } from '../services/directory.service';
import { UserAvatarComponent } from '../components/user-avatar/user-avatar.component';
import { CalendarService } from '../services/calendar.service';
import { CalendarSidePanelComponent } from '../components/calendar-side-panel/calendar-side-panel.component';
import { NotificationService } from '../services/notification.service';
import { PresenceService } from '../services/presence.service';
import { UserSettingsService } from '../services/user-settings.service';
import { ThemeService } from '../core/services/theme.service';
import { UserStatus } from '../models/user-settings.model';
import { RealtimeService } from '../services/realtime.service';
import { DisplayTimezoneService } from '../services/display-timezone.service';
import { StorageService } from '../core/services/storage.service';
import { KeyboardInsetService } from '../core/services/keyboard-inset.service';
import { StorageKeys } from '../core/constants/storage-keys.constant';
import { ChannelDto, ChannelType } from '../models/channel.model';
import { MessageDto } from '../models/message.model';
import { HighlightSegment, highlightSegments, snippetAround } from '../utils/search-highlight.util';
import { DirectoryUser, UserMemberships } from '../models/directory.model';
import { NotificationDto, NotificationType } from '../models/notification.model';
import { MeetingToastComponent } from '../components/meeting-toast/meeting-toast.component';
import { stripBakedUtc } from '../utils/reminder-preview.util';
import { CreateChannelDialogComponent } from '../components/create-channel-dialog/create-channel-dialog.component';
import { ConfirmDialogComponent } from '../components/confirm-dialog/confirm-dialog.component';
import { ConfirmDialogService } from '../services/confirm-dialog.service';
import { SettingsDialogComponent, SettingsTab } from '../components/settings-dialog/settings-dialog.component';
import { AvatarMenuComponent } from '../components/avatar-menu/avatar-menu.component';
import { GroupDmDialogComponent } from '../components/group-dm-dialog/group-dm-dialog.component';
import { ToastHostComponent } from '../components/toast-host/toast-host.component';
import { ImageViewerComponent } from '../components/image-viewer/image-viewer.component';
import { ConnectionBannerComponent } from '../components/connection-banner/connection-banner.component';
import { BrandLogoComponent } from '../components/brand-logo/brand-logo.component';
import { IncomingCallDialogComponent } from '../components/incoming-call-dialog/incoming-call-dialog.component';
import { RingtoneService } from '../core/services/ringtone.service';
import { CallService } from '../services/call.service';
import { CallInviteEvent, CallPreviewChoice } from '../models/call.model';
import { isGeneratedGroupName } from '../utils/group-name.util';

export type SideTab = 'channels' | 'notifications' | 'calendar';

@Component({
  selector: 'app-shell-layout',
  standalone: true,
  imports: [BrandLogoComponent, DatePipe, RouterOutlet, CreateChannelDialogComponent, ConfirmDialogComponent, SettingsDialogComponent, AvatarMenuComponent, GroupDmDialogComponent, ToastHostComponent,
    ImageViewerComponent, ConnectionBannerComponent, CalendarSidePanelComponent, NgClass, IncomingCallDialogComponent, UserAvatarComponent, MeetingToastComponent],
  templateUrl: './shell-layout.component.html',
  styleUrl: './shell-layout.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShellLayoutComponent implements OnInit {
  protected readonly auth         = inject(AuthService);
  private readonly sendQueue      = inject(SendQueueService);
  private readonly messageSvc     = inject(MessageService);
  protected readonly realtime     = inject(RealtimeService);
  protected readonly notification = inject(NotificationService);
  protected readonly presence     = inject(PresenceService);
  protected readonly settings     = inject(UserSettingsService);
  protected readonly theme        = inject(ThemeService);
  private readonly confirmDialog  = inject(ConfirmDialogService);
  /** Viewer's display timezone, read from DASHBOARD — used to render notification times. */
  protected readonly tz           = inject(DisplayTimezoneService);
  private readonly channelSvc     = inject(ChannelService);
  private readonly directory      = inject(DirectoryService);
  private readonly calendar       = inject(CalendarService);
  private readonly storage        = inject(StorageService);
  private readonly router         = inject(Router);
  private readonly destroyRef     = inject(DestroyRef);
  private readonly document       = inject(DOCUMENT);

  readonly ChannelType      = ChannelType;
  readonly NotificationType = NotificationType;

  constructor() {
    // Realtime message/typing events are scoped to each channel's SignalR group, so the
    // connection must join every channel the user can see for sidebar unread + typing to work.
    // Re-runs on (re)connect and whenever the channel list changes; JoinChannel is idempotent.
    effect(() => {
      if (this.realtime.connectionState() === 'connected') {
        for (const c of this.channels()) void this.realtime.joinChannel(c.id);
      }
    });

    // Browser tab badge — reflect total unread in the document title (e.g. "(3) Epoch Team").
    effect(() => {
      const n = this.totalUnread();
      this.document.title = n > 0 ? `(${n > 99 ? '99+' : n}) Epoch Team` : 'Epoch Team';
    });

    // Clear the unread badge whenever a channel is opened (covers deep-links + sidebar clicks).
    effect(() => {
      const id = this.channelSvc.selectedId();
      if (id) this.clearChannelUnread(id);
    });
  }

  private audioCtx?: AudioContext;
  private lastBeepAt = 0;

  /** Plays a short, subtle notification beep (throttled to once per 2s). */
  private playBeep(): void {
    const now = Date.now();
    if (now - this.lastBeepAt < 2_000) return;
    this.lastBeepAt = now;
    try {
      this.audioCtx ??= new AudioContext();
      const ctx = this.audioCtx;
      if (ctx.state === 'suspended') void ctx.resume();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 660;
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.25);
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.25);
    } catch { /* audio not available — ignore */ }
  }

  // ── State ────────────────────────────────────────────────────────────────
  protected readonly activeTab         = signal<SideTab>('channels');
  protected readonly channels          = signal<ChannelDto[]>([]);
  protected readonly workspaceId       = signal<string>('');
  protected readonly workspaceName     = signal('Workspace');
  /** The currently open channel id (app state, not the URL). Drives sidebar active highlight. */
  protected readonly selectedChannelId = this.channelSvc.selectedId;
  /** Unread per channel — shared via ChannelService so the welcome screen sees the same numbers. */
  protected readonly unreadMap         = this.channelSvc.unreadMap;
  /** Channel ids with an unread message that @mentions the viewer — drives the "@" badge. */
  protected readonly mentionMap        = signal<Record<string, boolean>>({});

  /**
   * Clears a channel's unread count and its mention flag together — reading a channel clears both,
   * and a stale "@" on an already-read channel is worse than no badge at all.
   * @param id Channel id.
   * @param remove True to drop the entries entirely (the channel is gone), false to zero the count.
   */
  private clearChannelUnread(id: string, remove = false): void {
    this.unreadMap.update(m => {
      if (remove) { const { [id]: _drop, ...rest } = m; return rest; }
      return m[id] ? { ...m, [id]: 0 } : m;
    });
    this.mentionMap.update(m => {
      if (!m[id]) return m;
      const { [id]: _drop, ...rest } = m;
      return rest;
    });
  }

  /**
   * Which pane the phone layout shows: the channel list, or the open conversation. Shared via
   * ChannelService because the channel page's Back button drives it too. Ignored above the phone
   * breakpoint, where both panes are visible at once.
   */
  protected readonly mobilePane = this.channelSvc.mobilePane;
  protected readonly createDialogOpen  = signal(false);
  /** The full settings dialog; the sidebar keeps only presence + sign-out. */
  protected readonly settingsDialogOpen = signal(false);
  /** Which pane the settings dialog opens on, chosen by the avatar menu row that asked for it. */
  protected readonly settingsTab = signal<SettingsTab>('notifications');

  // ── Account menu (spec page 10) ──────────────────────────────────────────
  /** Whether the avatar-anchored account menu is open. */
  protected readonly avatarMenuOpen = signal(false);
  /** Viewport y of the avatar's bottom edge, so the menu can sit against it. */
  protected readonly avatarAnchorBottom = signal(0);
  /** The rail avatar button, to measure against and to hand focus back to on close. */
  private readonly avatarBtn = viewChild<ElementRef<HTMLButtonElement>>('avatarBtn');

  /** Opens or closes the account menu, measuring the avatar as it opens. */
  protected toggleAvatarMenu(): void {
    if (this.avatarMenuOpen()) { this.closeAvatarMenu(); return; }
    const el = this.avatarBtn()?.nativeElement;
    if (el) this.avatarAnchorBottom.set(Math.round(el.getBoundingClientRect().bottom));
    this.avatarMenuOpen.set(true);
  }

  /** Closes the account menu and returns focus to the avatar that opened it. */
  protected closeAvatarMenu(): void {
    this.avatarMenuOpen.set(false);
    this.avatarBtn()?.nativeElement.focus();
  }

  /** Opens the settings dialog on one pane. @param tab The pane the menu row named. */
  protected openSettingsOn(tab: SettingsTab): void {
    this.settingsTab.set(tab);
    this.settingsDialogOpen.set(true);
  }
  protected readonly loadingChannels   = signal(true);
  protected readonly loadingNotifs     = signal(false);

  /** The meeting reminder currently shown as a card, or null. The newest one wins. */
  protected readonly meetingReminder = signal<NotificationDto | null>(null);

  /**
   * Opens the meeting's channel and starts its call, then clears the card.
   * @param n The reminder that was acted on.
   */
  protected joinFromReminder(n: NotificationDto): void {
    this.meetingReminder.set(null);
    if (!n.channelId) return;
    this.channelSvc.requestCall(n.channelId);
    void this.router.navigate(['/', this.orgAlias(), 'channels']);
  }

  /**
   * Hides the reminder card. The notification itself stays in the bell — dismissing the card
   * is not the same as having dealt with the meeting.
   * @param id The reminder's id.
   */
  protected dismissReminder(id: string): void {
    if (this.meetingReminder()?.id === id) this.meetingReminder.set(null);
  }

  // ── Search ───────────────────────────────────────────────────────────────
  protected readonly searchQuery = signal('');

  /** Workspace-wide message hits for the current term; empty until one settles. */
  protected readonly messageResults = signal<MessageDto[]>([]);

  /** True while a message search is pending, so the section can show a skeleton rather than nothing. */
  protected readonly messageSearchLoading = signal(false);

  /** Pending debounce timer for {@link scheduleMessageSearch}. */
  private messageSearchTimer?: ReturnType<typeof setTimeout>;

  // ── Current-user memberships (for permission checks) ─────────────────────
  /** Cached memberships response; populated once on init. */
  private readonly myMemberships = signal<UserMemberships | null>(null);

  /**
   * True when the current user may create new public channels.
   * Requires global-admin status OR the ManageChannels workspace privilege.
   */
  protected readonly canCreateChannel = computed(() => {
    const m = this.myMemberships();
    if (!m) return false;
    if (m.isGlobalAdmin) return true;
    const wsId = this.workspaceId();
    const repo  = m.repositories.find(r => r.repositoryId === wsId);
    return repo?.permissions?.includes('ManageChannels') ?? false;
  });

  // ── Workspace members (full list — used for People search results) ────────
  /** Full list of org members (union across the user's repos); powers People search + Online list. */
  private readonly workspaceMembers  = signal<DirectoryUser[]>([]);
  /** Id of the member currently being opened as a DM (shows a spinner). */
  protected readonly openingDmForId  = signal<string | null>(null);

  /** Whether the "New group message" dialog is open. */
  protected readonly groupDmOpen  = signal(false);
  /** True while a group DM is being opened. */
  protected readonly creatingGroup = signal(false);
  /** People offered in the group dialog: workspace members minus the current user. */
  protected readonly groupCandidates = computed(() => {
    const me = this.auth.currentUser()?.id;
    return this.workspaceMembers().filter(m => m.id !== me && !m.isDeleted);
  });

  // ── Repo groups (collapse/expand) ─────────────────────────────────────────
  /** Per-repo collapsed state: repoId → true when collapsed. */
  private readonly collapsedRepos = signal<Record<string, boolean>>({});
  /** repoId being targeted by the New Channel dialog. */
  private readonly createRepoId   = signal<string>('');

  // ── Typing indicators (sidebar, across all channels) ──────────────────────
  /** channelId → list of other users currently typing. */
  private readonly typingMap    = signal<Record<string, string[]>>({});
  private readonly typingTimers = new Map<string, ReturnType<typeof setTimeout>>();

  // ── DM activity tracking (client-side; updated on realtime events) ────────
  /** Maps channelId → last-message timestamp (ms epoch). Used to sort DMs by recency. */
  private readonly dmLastActivity = signal<Record<string, number>>({});

  // ── Derived ──────────────────────────────────────────────────────────────
  readonly publicChannels = computed(() =>
    this.channels().filter(c => c.type !== ChannelType.Dm && c.type !== ChannelType.GroupDm)
  );
  readonly dmChannels = computed(() =>
    this.channels().filter(c => c.type === ChannelType.Dm || c.type === ChannelType.GroupDm)
  );
  readonly totalUnread = computed(() =>
    Object.values(this.unreadMap()).reduce((s, n) => s + n, 0)
  );

  /**
   * Public channels filtered by the sidebar search query.
   * Matches on channel name (case-insensitive).
   */
  readonly filteredPublicChannels = computed(() => {
    const q = this.searchQuery().toLowerCase().trim();
    const chs = this.publicChannels();
    return q ? chs.filter(c => c.name.toLowerCase().includes(q)) : chs;
  });

  /**
   * Workspace members whose name or email matches the sidebar search query.
   * Empty when there is no query — only used to power the People search section.
   * The current user is excluded from results.
   */
  readonly filteredMembers = computed(() => {
    const q      = this.searchQuery().toLowerCase().trim();
    const selfId = this.auth.currentUser()?.id ?? '';
    if (!q) return [];
    return this.workspaceMembers()
      .filter(m => m.id !== selfId && !m.isDeleted)
      .filter(m =>
        m.name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q)
      );
  });

  /**
   * DM channels filtered by search query AND sorted by:
   *  1. Online status first
   *  2. Most recent message activity
   */
  readonly filteredDmChannels = computed(() => {
    const q      = this.searchQuery().toLowerCase().trim();
    const map    = this.dmLastActivity();
    const sorted = [...this.dmChannels()]
      .sort((a, b) => {
        const aOnline = this.presence.getStatus(this.dmUserId(a)) === 'Online' ? 0 : 1;
        const bOnline = this.presence.getStatus(this.dmUserId(b)) === 'Online' ? 0 : 1;
        if (aOnline !== bOnline) return aOnline - bOnline;
        // Fall back to most-recent-message then channel creation date
        const aTime = map[a.id] ?? new Date(a.createdAt).getTime();
        const bTime = map[b.id] ?? new Date(b.createdAt).getTime();
        return bTime - aTime;
      });
    return q ? sorted.filter(c => this.dmName(c).toLowerCase().includes(q)) : sorted;
  });

  /**
   * Public channels grouped by repository (the workspace = org contains many repos).
   * Only repos the user belongs to are shown; when searching, empty groups are hidden.
   */
  readonly repoGroups = computed(() => {
    const m = this.myMemberships();
    if (!m) return [];
    const q   = this.searchQuery().toLowerCase().trim();
    const pub = this.publicChannels();
    return m.repositories
      .filter(r => !r.isArchived)
      .map(r => ({
        repo: r,
        channels: pub
          .filter(c => c.workspaceId === r.repositoryId)
          .filter(c => !q || c.name.toLowerCase().includes(q)),
      }))
      .filter(g => !q || g.channels.length > 0);
  });

  /**
   * Every channel and DM with something unread, mentions first and then by unread count — the
   * "Unreads" section at the top of the sidebar, so what to read next does not have to be hunted
   * for among the read channels below. Empty when everything is read, and the section disappears.
   */
  readonly unreadChannels = computed(() => {
    const unread  = this.unreadMap();
    const mention = this.mentionMap();
    const q = this.searchQuery().toLowerCase().trim();
    return this.channels()
      .filter(c => (unread[c.id] ?? 0) > 0)
      .filter(c => !q || this.channelLabel(c).toLowerCase().includes(q))
      .sort((a, b) => {
        const m = Number(!!mention[b.id]) - Number(!!mention[a.id]);
        return m !== 0 ? m : (unread[b.id] ?? 0) - (unread[a.id] ?? 0);
      });
  });

  /** The name to show for a channel — the partner's name for a DM, the channel name otherwise. */
  protected channelLabel(ch: ChannelDto): string {
    return ch.type === ChannelType.Dm || ch.type === ChannelType.GroupDm ? this.dmName(ch) : ch.name;
  }

  /**
   * The other participant's user id for a DM channel (from the server's OtherUserId),
   * used to key presence and resolve the display name.
   * @param ch DM channel.
   */
  protected dmUserId(ch: ChannelDto): string {
    return ch.otherUserId ?? ch.id;
  }

  /**
   * Display name for a DM = the other participant's name (the stored channel name is an internal
   * "dm-{id}-{id}" slug). Falls back to the raw name until the member list resolves.
   * @param ch DM channel.
   */
  protected dmName(ch: ChannelDto): string {
    // A group the user has named keeps that name. Until then the stored name is the server's
    // "gdm-{hash}" placeholder, which is an id rather than something to show.
    if (ch.type === ChannelType.GroupDm && !isGeneratedGroupName(ch.name)) return ch.name;

    // Group DM: name it from its members (everyone but me), e.g. "An, Bình, +2".
    if (ch.type === ChannelType.GroupDm && ch.groupMemberIds?.length) {
      const me = this.auth.currentUser()?.id;
      const names = ch.groupMemberIds
        .filter(id => id !== me)
        .map(id => this.workspaceMembers().find(m => m.id === id)?.name ?? '…');
      if (!names.length) return ch.name;
      const shown = names.slice(0, 3).join(', ');
      return names.length > 3 ? `${shown} +${names.length - 3}` : shown;
    }
    const uid = ch.otherUserId;
    return (uid ? this.workspaceMembers().find(m => m.id === uid)?.name : null) ?? ch.name;
  }

  /**
   * Avatar colour for a DM's other participant, so a ringing call looks like the person it is
   * from rather than a grey placeholder.
   * @param ch DM channel.
   * @returns The palette class, or a neutral one until the member list resolves.
   */
  protected dmAvatarClass(ch: ChannelDto): string {
    const uid = ch.otherUserId;
    return (uid ? this.workspaceMembers().find(m => m.id === uid)?.avatarClass : null) ?? 'bg-slate-600';
  }

  /**
   * Uploaded picture for a DM's other participant.
   * @param ch DM channel.
   * @returns The picture URL, or null to fall back to the colour and initial.
   */
  protected dmAvatarUrl(ch: ChannelDto): string | null {
    const uid = ch.otherUserId;
    return (uid ? this.workspaceMembers().find(m => m.id === uid)?.avatarUrl : null) ?? null;
  }

  /** @returns true when the given repo group is collapsed. @param repoId Repository id. */
  protected isRepoCollapsed(repoId: string): boolean {
    return this.collapsedRepos()[repoId] ?? false;
  }

  /** Toggles a repo group's collapsed state. @param repoId Repository id. */
  protected toggleRepo(repoId: string): void {
    this.collapsedRepos.update(m => ({ ...m, [repoId]: !(m[repoId] ?? false) }));
  }

  /** @returns true when someone else is currently typing in the channel. @param channelId Channel id. */
  protected isTyping(channelId: string): boolean {
    return (this.typingMap()[channelId]?.length ?? 0) > 0;
  }

  /** @returns true when the user may create channels in the given repo (admin or ManageChannels). @param repoId Repository id. */
  protected canCreateChannelForRepo(repoId: string): boolean {
    const m = this.myMemberships();
    if (!m) return false;
    if (m.isGlobalAdmin) return true;
    return m.repositories.find(r => r.repositoryId === repoId)?.permissions?.includes('ManageChannels') ?? false;
  }

  /** Tracks the on-screen keyboard so the composer stays above it on a phone. */
  private readonly keyboardInset = inject(KeyboardInsetService);
  /** effect() in ngOnInit needs an injection context explicitly. */
  private readonly injector      = inject(Injector);

  ngOnInit(): void {
    this.keyboardInset.start();
    // The channel page restores the queue so it can draw the pending rows, but a session that
    // opens on Calendar or Activity never reaches it — and the messages sit undelivered. The
    // shell flushes regardless of where the user lands; the page still owns the rendering.
    void this.flushPendingSends();
    this.subscribeDialogRequests();
    this.realtime.connect();
    this.notification.list().subscribe();
    this.tz.load();
    this.resolveWorkspace();
    this.subscribeRealtimeEvents();
    this.subscribeCalls();

    // Deep link or reload on a non-channel route: the rail must show that tab, not the
    // 'channels' default. Driven off the URL's last segment, which is also the tab name.
    const segment = this.router.url.split('?')[0].split('/').filter(Boolean).pop();
    if (segment === 'calendar' || segment === 'notifications') this.activeTab.set(segment);

    // Load the current user's own custom status (CF-19) so it shows after a reload, not just after a set.
    const selfId = this.auth.currentUser()?.id;
    if (selfId) this.presence.fetchCustomStatuses([selfId]).subscribe();
  }

  /**
   * Sends anything a previous session left queued, wherever the user lands. Deliberately does
   * not touch any timeline: the open channel redraws from the server response, and a queued
   * message for a channel that is not open has nowhere to be drawn.
   *
   * Each send keeps its original idempotency key, so a message the server already accepted
   * comes back as that message rather than a duplicate.
   */
  private async flushPendingSends(): Promise<void> {
    if (this.document.defaultView?.navigator.onLine === false) return;
    const authorId = this.auth.currentUser()?.id;
    if (!authorId) return;

    const entries = await this.sendQueue.list(authorId);
    for (const e of entries) {
      this.messageSvc.send(e.channelId, e.request).subscribe({
        next: () => void this.sendQueue.remove(e.clientMessageId),
        // Leave it queued: the next reconnect or reload tries again, and list() expires it.
        error: () => undefined,
      });
    }
  }

  // ── Tab navigation ────────────────────────────────────────────────────────
  /** Sets the active sidebar tab. @param tab Target tab. */
  protected setTab(tab: SideTab): void {
    this.activeTab.set(tab);
    if (tab === 'notifications') this.reloadNotifications();

    // The outlet has to follow the rail — picking Activity used to reload the list while the main
    // area still showed the open channel, leaving the full Activity page unreachable (IMP-34).
    void this.router.navigate(['/', this.orgAlias(), tab]);
  }

  // ── Channel navigation ────────────────────────────────────────────────────
  /** The current tenant alias (org) used as the route prefix. */
  private orgAlias(): string {
    return this.myMemberships()?.orgAlias
      ?? this.router.url.split('/').filter(Boolean)[0]
      ?? '';
  }

  /** Navigates to a channel by slug (under the org alias). @param ch Channel to open. */
  protected navigate(ch: ChannelDto): void {
    this.channelSvc.selectChannel(ch.id);
    this.channelSvc.showChatPane();
    void this.router.navigate(['/', this.orgAlias(), 'channels']);
  }

  /**
   * Opens a DM channel with the selected member.
   * Reuses an existing DM if one already exists (matched by channel name);
   * otherwise creates a new DM channel and adds the user as a member.
   * @param member The workspace member to DM.
   */
  protected navigateToMember(member: DirectoryUser): void {
    if (this.openingDmForId()) return; // already opening one

    // Backend find-or-creates the canonical DM (matched by both members) and adds both.
    this.openingDmForId.set(member.id);
    this.channelSvc
      .openDm(this.workspaceId(), member.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ch => {
          // Add to local list if not already there.
          if (!this.channels().some(c => c.id === ch.id)) {
            this.channels.update(cs => [...cs, ch]);
            this.channelSvc.updateCache(this.channels());
            // Seed activity map for sort order.
            this.dmLastActivity.update(m => ({
              ...m,
              [ch.id]: new Date(ch.createdAt).getTime(),
            }));
          }
          this.openingDmForId.set(null);
          this.clearSearch();
          this.navigate(ch);
        },
        error: () => this.openingDmForId.set(null),
      });
  }

  /** Opens (find-or-creates) a group DM with the chosen people, then navigates to it. */
  protected createGroupDm(memberIds: string[]): void {
    if (this.creatingGroup()) return;
    this.creatingGroup.set(true);
    this.channelSvc
      .openGroupDm(this.workspaceId(), memberIds)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ch => {
          if (!this.channels().some(c => c.id === ch.id)) {
            this.channels.update(cs => [...cs, ch]);
            this.channelSvc.updateCache(this.channels());
            this.dmLastActivity.update(m => ({ ...m, [ch.id]: new Date(ch.createdAt).getTime() }));
          }
          this.creatingGroup.set(false);
          this.groupDmOpen.set(false);
          this.navigate(ch);
        },
        error: () => this.creatingGroup.set(false),
      });
  }

  /**
   * Opens the dialogs the welcome screen asks for. It sits in the routed page, not under this
   * component, so the request arrives as a counter on ChannelService rather than an @Output.
   */
  private subscribeDialogRequests(): void {
    let seenNew = this.channelSvc.newMessageRequest();
    let seenCreate = this.channelSvc.createChannelRequest();

    effect(() => {
      const n = this.channelSvc.newMessageRequest();
      if (n !== seenNew) { seenNew = n; this.groupDmOpen.set(true); }
    }, { injector: this.injector });

    effect(() => {
      const n = this.channelSvc.createChannelRequest();
      if (n === seenCreate) return;
      seenCreate = n;
      // Channels belong to a repository; with no repo chosen yet, use the first one they are in.
      const repoId = this.myMemberships()?.repositories.find(r => !r.isArchived)?.repositoryId;
      if (repoId) this.openCreateDialog(repoId);
    }, { injector: this.injector });
  }

  // ── Create channel dialog ─────────────────────────────────────────────────
  /** Opens the New Channel dialog for a specific repository. @param repoId Target repository id. */
  protected openCreateDialog(repoId: string): void {
    this.createRepoId.set(repoId);
    this.createDialogOpen.set(true);
  }

  /** The repository id the create-channel dialog targets. */
  protected readonly createChannelRepoId = computed(() => this.createRepoId());

  /** Name of that repository, so the dialog can state which hub it is creating in. */
  protected readonly createChannelHubName = computed(() =>
    this.myMemberships()?.repositories.find(r => r.repositoryId === this.createRepoId())
      ?.repositoryName ?? '');

  /** Called when the dialog emits the created channel. @param ch New channel. */
  protected onChannelCreated(ch: ChannelDto): void {
    this.channels.update(cs => [...cs, ch]);
    this.channelSvc.updateCache(this.channels());
    this.createDialogOpen.set(false);
    this.navigate(ch);
  }

  /**
   * A notification's body: the preview, plus the event time in the viewer's own timezone when the
   * notification is about a moment (a reminder).
   * @param n The notification.
   * @returns Text to show as the preview line.
   * @remarks
   * The time is composed here rather than on the server because only the client knows the viewer's
   * zone — the server would have to write "UTC" and leave every reader to convert it themselves.
   */
  protected notifPreview(n: NotificationDto): string {
    // Older rows baked the UTC time into the preview; strip it so the time is shown once,
    // in the viewer's own zone (spec page 7, note 2).
    const text = stripBakedUtc(n.preview);
    if (!n.occursAtUtc) return text;
    return `${text} · ${this.tz.formatInstant(n.occursAtUtc)}`;
  }

  // ── Notifications helpers ─────────────────────────────────────────────────
  /** Human label for a notification type. @param type Notification type enum value. */
  protected typeLabel(type: NotificationType): string {
    switch (type) {
      case NotificationType.Mention:       return 'Mention';
      case NotificationType.DirectMessage: return 'Direct message';
      case NotificationType.EventReminder: return 'Event reminder';
      default:                             return 'System';
    }
  }

  /** Emoji icon for a notification type (shown in the row's icon chip). @param type Notification type. */
  protected typeIcon(type: NotificationType): string {
    switch (type) {
      case NotificationType.Mention:       return '@';
      case NotificationType.DirectMessage: return '✉️';
      case NotificationType.EventReminder: return '📅';
      default:                             return '🔔';
    }
  }

  /**
   * Where a notification came from — "#channel", a DM partner's name, or '' when unknown — so the user
   * can tell a mention in a busy channel apart from one in a DM.
   * @param n The notification.
   * @returns A short source label, or '' when the channel isn't known locally.
   */
  protected notifWhere(n: NotificationDto): string {
    if (!n.channelId) return '';
    const ch = this.channels().find(c => c.id === n.channelId);
    if (!ch) return '';
    return (ch.type === ChannelType.Dm || ch.type === ChannelType.GroupDm) ? this.dmName(ch) : `#${ch.name}`;
  }

  /**
   * Marks a notification read and navigates to its channel if linked.
   * @param n Notification to open.
   */
  protected openNotification(n: NotificationDto): void {
    if (!n.isRead) {
      this.notification.markRead(n.id).subscribe();
      this.notification.markReadLocally(n.id);
    }

    // A reminder's channelId is the event's channel, not somewhere to read messages — open the
    // event itself on the calendar. sourceId is the event id (UserNotification.EventReminder).
    if (n.type === NotificationType.EventReminder) {
      this.setTab('calendar');
      if (n.sourceId) this.calendar.requestOpen(n.sourceId);
      void this.router.navigate(['/', this.orgAlias(), 'calendar']);
      return;
    }

    if (n.channelId) {
      this.channelSvc.selectChannel(n.channelId);
      void this.router.navigate(['/', this.orgAlias(), 'channels']);
    }
  }

  /** Marks all notifications as read. */
  protected markAllNotificationsRead(): void {
    this.notification.markAllRead().subscribe();
    this.notification.markAllReadLocally();
  }

  // ── User settings (status + quiet hours) ─────────────────────────────────
  /**
   * Selectable presence statuses. `dot` is the presence-dot modifier class; `short` is what fits in
   * the segmented control (the 260px sidebar cannot hold "Do Not Disturb"), with `label` kept for the
   * tooltip and screen readers.
   */
  protected readonly statusOptions: readonly { value: UserStatus; label: string; short: string; dot: string }[] = [
    { value: 'Active',       label: 'Active',         short: 'Active', dot: 'presence-online' },
    { value: 'Away',         label: 'Away',           short: 'Away',   dot: 'presence-away' },
    { value: 'DoNotDisturb', label: 'Do Not Disturb', short: 'DND',    dot: 'presence-dnd' },
  ];

  /** Sets the current user's presence status. @param status Chosen status. */
  protected setStatus(status: UserStatus): void { this.settings.setStatus(status); }

  // ── Custom status (CF-19) ─────────────────────────────────────────────────
  /** Whether the "Set a status" dialog is open. */

  /** The current user's live custom status (emoji + note), or null when none/expired. */
  protected readonly myCustomStatus = computed(() => {
    const id = this.auth.currentUser()?.id;
    return id ? this.presence.getCustomStatus(id) : null;
  });

  /** Clears the current user's custom status without opening the dialog. */
  protected async clearCustomStatus(): Promise<void> {
    await this.presence.setCustomStatus('', '', null);
  }

  /**
   * Presence-dot modifier class for ANOTHER user, reflecting their live status.
   * Online → green, Away → orange, Do Not Disturb → red, otherwise grey (offline).
   * @param userId The user whose presence to render.
   */
  protected presenceDot(userId: string): string {
    switch (this.presence.getStatus(userId)) {
      case 'Online':       return 'presence-online';
      case 'Away':         return 'presence-away';
      case 'DoNotDisturb': return 'presence-dnd';
      default:             return 'presence-offline';
    }
  }

  /** Presence-dot modifier class for the current user's own status (drives the rail avatar dot). */
  protected readonly ownStatusDot = computed(() => {
    if (this.realtime.connectionState() !== 'connected') return 'presence-offline';
    return this.statusOptions.find(o => o.value === this.settings.status())?.dot ?? 'presence-online';
  });

  // ── Logout ───────────────────────────────────────────────────────────────
  async logout(): Promise<void> {
    // Confirmed: signing out drops any unsent drafts, and the button sits one row below
    // "More settings" where a mis-tap is easy.
    const ok = await this.confirmDialog.confirm({
      title: 'Sign out?',
      description: 'You will need to sign in again to read or send messages.',
      confirmText: 'Sign out',
      tone: 'danger',
    });
    if (!ok) return;
    await this.realtime.disconnect();
    this.auth.logout();
  }

  // ── Search ───────────────────────────────────────────────────────────────
  /** Updates the sidebar search query from native input event. @param event Input event. */
  protected onSearchInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.searchQuery.set(value);
    this.scheduleMessageSearch(value);
  }

  /** Clears the sidebar search. */
  protected clearSearch(): void {
    this.searchQuery.set('');
    this.scheduleMessageSearch('');
  }

  /**
   * Debounces the message search. Channel and people filtering is local and instant, but this one
   * is a request per keystroke otherwise — and a two-character term matches most of the history,
   * so it is also the most expensive query to fire by accident.
   * @param term The raw search text.
   */
  private scheduleMessageSearch(term: string): void {
    clearTimeout(this.messageSearchTimer);
    const q = term.trim();
    // Below three characters the result set is noise, and the user is still typing.
    if (q.length < 3 || !this.workspaceId()) {
      this.messageResults.set([]);
      this.messageSearchLoading.set(false);
      return;
    }
    this.messageSearchLoading.set(true);
    this.messageSearchTimer = setTimeout(() => this.runMessageSearch(q), 300);
  }

  /**
   * Runs the workspace-wide message search for a settled term.
   * @param term Trimmed search text, at least three characters.
   */
  private runMessageSearch(term: string): void {
    this.messageSvc.searchWorkspace(this.workspaceId(), term)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: results => {
          // A slower earlier request must not overwrite a newer term's results.
          if (this.searchQuery().trim() !== term) return;
          this.messageResults.set(results);
          this.messageSearchLoading.set(false);
        },
        // A failed search shows no results rather than a stuck spinner; the error interceptor
        // already raises the connection banner when the server is actually unreachable.
        error: () => {
          this.messageResults.set([]);
          this.messageSearchLoading.set(false);
        },
      });
  }

  /** Opens the channel a search result belongs to and jumps to that message. */
  protected openMessageResult(message: MessageDto): void {
    this.channelSvc.requestOpenMessage(message.channelId, message.id);
    void this.router.navigate(['/', this.orgAlias(), 'channels']);
  }

  /**
   * Name of the channel a search result came from, so a hit is attributable without opening it.
   * @param channelId Channel the message belongs to.
   */
  protected resultChannelName(channelId: string): string {
    const ch = this.channels().find(c => c.id === channelId);
    return ch ? this.channelLabel(ch) : 'Unknown channel';
  }

  /**
   * A result's body as highlighted runs, trimmed to a snippet around the first match.
   * @param body The message text.
   * @returns Segments to render; matched runs carry `match: true`.
   */
  protected resultSegments(body: string): HighlightSegment[] {
    const term = this.searchQuery().trim();
    return highlightSegments(snippetAround(body, term), term);
  }

  // ── Private ──────────────────────────────────────────────────────────────

  /**
   * Resolves the workspace once on init. In the org model the **workspace = organization**,
   * so the header always shows the org name (from memberships), consistently whether or not
   * a repository was cached. Also caches memberships for `canCreateChannel`.
   */
  private resolveWorkspace(): void {
    this.directory.getMyMemberships()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: m => {
          this.myMemberships.set(m);
          // Workspace title = organization name (falls back gracefully for legacy payloads).
          this.workspaceName.set(m?.orgName || 'Workspace');

          const repos = (m?.repositories ?? []).filter(r => !r.isArchived);
          if (!repos.length) { this.channels.set([]); this.loadingChannels.set(false); return; }

          // Default repo for new DMs = cached-or-first.
          const cached = this.storage.getString(StorageKeys.activeWorkspace);
          const active = repos.find(r => r.repositoryId === cached) ?? repos[0];
          this.storage.setString(StorageKeys.activeWorkspace, active.repositoryId);
          this.workspaceId.set(active.repositoryId);

          this.loadAllChannels(repos.map(r => r.repositoryId));
        },
        error: () => this.loadingChannels.set(false),
      });
  }

  /**
   * Loads channels + members across every repository the user belongs to and merges them.
   * The workspace is the organization; channels are grouped per repo in the sidebar.
   * @param repoIds Repositories the user is a member of.
   */
  private loadAllChannels(repoIds: string[]): void {
    this.loadingChannels.set(true);

    // Channels — one list() per repo; the endpoint already filters to public-or-member.
    forkJoin(repoIds.map(id => this.channelSvc.list(id).pipe(catchError(() => of([])))))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: lists => {
          const byId = new Map<string, ChannelDto>();
          lists.flat().forEach(c => byId.set(c.id, c)); // dedupe (a DM can surface under >1 repo)
          const channels = [...byId.values()];
          this.channels.set(channels);
          this.channelSvc.updateCache(channels);

          // Badges start from the server's count, so a reload or another device shows the real unread state.
          const unread: Record<string, number> = {};
          channels.forEach(c => { if (c.unreadCount) unread[c.id] = c.unreadCount; });
          this.unreadMap.set(unread);

          const init: Record<string, number> = {};
          channels
            .filter(c => c.type === ChannelType.Dm || c.type === ChannelType.GroupDm)
            .forEach(c => { init[c.id] = new Date(c.createdAt).getTime(); });
          this.dmLastActivity.set(init);

          this.loadingChannels.set(false);

          const dmIds = channels
            .filter(c => c.type === ChannelType.Dm || c.type === ChannelType.GroupDm)
            .map(c => c.id);
          if (dmIds.length) this.presence.fetchStatuses(dmIds).subscribe();
        },
        error: () => this.loadingChannels.set(false),
      });

    // Members — union across repos for People search + the Online section.
    forkJoin(repoIds.map(id => this.directory.listWorkspaceMembers(id).pipe(catchError(() => of([])))))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: lists => {
          const byId = new Map<string, DirectoryUser>();
          lists.flat().forEach(u => byId.set(u.id, u));
          const members = [...byId.values()];
          this.workspaceMembers.set(members);

          // The JWT carries no avatar, so the rail would otherwise show the theme accent rather
          // than the colour (or picture) this user chose in DASHBOARD. Their own row is already
          // in this list — no extra request.
          const me = this.auth.currentUser()?.id;
          const mine = me ? byId.get(me) : undefined;
          if (mine) this.auth.applyDirectoryProfile(mine.avatarUrl, mine.avatarClass);

          if (members.length) this.presence.fetchStatuses(members.map(u => u.id)).subscribe();
        },
        error: () => { /* non-critical */ },
      });
  }

  private reloadNotifications(): void {
    if (this.loadingNotifs()) return;
    this.loadingNotifs.set(true);
    this.notification.list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.loadingNotifs.set(false),
        error: () => this.loadingNotifs.set(false),
      });
  }

  // ── Incoming calls ────────────────────────────────────────────────────────
  private readonly ringtone = inject(RingtoneService);
  private readonly calls    = inject(CallService);

  /** Channel of a call being offered, or null. Shown app-wide, not per channel page. */
  protected readonly incomingCallChannelId = signal<string | null>(null);

  /** The ringing conversation, for the dialog's name and avatar. */
  protected readonly incomingCallChannel = computed(() =>
    this.channels().find(c => c.id === this.incomingCallChannelId()) ?? null);

  /**
   * Answers the call with whatever devices were last chosen.
   *
   * No pre-join screen on this side: the caller is already waiting, the devices are the ones
   * this user settled on last time, and anything wrong with them is fixable from the call
   * window itself.
   */
  protected acceptCall(): void {
    const id = this.incomingCallChannelId();
    const ch = this.incomingCallChannel();
    const title = ch ? this.channelLabel(ch) : 'Call';
    this.dismissIncomingCall();
    if (!id) return;

    const prefs = this.storage.get<{ microphoneId?: string; speakerId?: string; micMuted?: boolean }>(
      'hub_call_devices') ?? {};
    const choice: CallPreviewChoice = {
      microphoneId: prefs.microphoneId ?? '',
      speakerId:    prefs.speakerId ?? '',
      cameraId:     '',
      micMuted:     prefs.micMuted ?? false,
      cameraOff:    true,
    };
    void this.calls.join(id, title, 'direct', choice);
  }

  /**
   * A call invite from somebody else, or null.
   *
   * Separate from {@link incomingCallChannelId} because the two differ in a way that matters:
   * a ringing call comes from a channel this user already belongs to, while an invite may be
   * to a meeting they are not in yet — accepting has to join the channel first.
   */
  protected readonly callInvite = signal<CallInviteEvent | null>(null);

  /** The inviter's display name, once the directory has answered. */
  protected readonly inviterName = computed(() =>
    this.workspaceMembers().find(m => m.id === this.callInvite()?.byUserId)?.name ?? 'Someone');

  /**
   * Accepts an invite: joins the channel, then its call.
   *
   * Joining first is what turns an invitee into a member — the call token endpoint re-checks
   * membership, so without it the join would be refused.
   */
  protected acceptInvite(): void {
    const invite = this.callInvite();
    this.callInvite.set(null);
    this.ringtone.stop();
    if (!invite) return;

    this.channelSvc.join(invite.channelId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.joinInvitedCall(invite),
        // Already a member: the join is a no-op refusal, and the call is still joinable.
        error: () => this.joinInvitedCall(invite),
      });
  }

  /** Declines an invite. Nothing is sent back: an invite is not a ringing phone. */
  protected declineInvite(): void {
    this.callInvite.set(null);
    this.ringtone.stop();
  }

  /** Opens the call the invite pointed at, with the devices this user settled on last time. */
  private joinInvitedCall(invite: CallInviteEvent): void {
    this.channelSvc.selectChannel(invite.channelId);
    void this.router.navigate(['/', this.orgAlias(), 'channels']);

    const prefs = this.storage.get<{ microphoneId?: string; speakerId?: string; micMuted?: boolean }>(
      'hub_call_devices') ?? {};
    void this.calls.join(invite.channelId, invite.eventTitle ?? 'Meeting', 'meeting', {
      microphoneId: prefs.microphoneId ?? '',
      speakerId:    prefs.speakerId ?? '',
      cameraId:     '',
      micMuted:     prefs.micMuted ?? false,
      cameraOff:    true,
    });
  }

  /** Declines, so the caller stops waiting rather than timing out. */
  protected declineCall(): void {
    const id = this.incomingCallChannelId();
    this.dismissIncomingCall();
    if (id) void this.realtime.declineCall(id);
  }

  /** Clears the prompt and silences the ringtone. */
  private dismissIncomingCall(): void {
    this.incomingCallChannelId.set(null);
    this.ringtone.stop();
  }

  /**
   * Keeps the app-wide call prompt in step.
   *
   * This lives in the shell rather than the channel page on purpose: a call has to reach the
   * person whatever they are looking at, and the page handler only existed while its own
   * conversation was open.
   */
  private subscribeCalls(): void {
    this.realtime.callStarted$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(e => {
        // Our own ring echoes back on other tabs; already in a call means this one can wait.
        if (e.byUserId === this.auth.currentUser()?.id) return;
        if (this.calls.inCall() || this.incomingCallChannelId()) return;
        this.incomingCallChannelId.set(e.channelId);
        this.ringtone.start();
      });

    this.realtime.callEnded$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(e => {
        if (this.incomingCallChannelId() === e.channelId) this.dismissIncomingCall();
      });

    this.realtime.callInviteReceived$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(e => {
        // Already in that call, or busy in another: an invite is not worth interrupting for.
        if (this.calls.inCall() || this.incomingCallChannelId()) return;
        this.callInvite.set(e);
        this.ringtone.start();
      });
  }

  private subscribeRealtimeEvents(): void {
    this.realtime.messageReceived$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(e => {
        const chId = e.channelId;

        // Update DM last-activity map to keep sort order fresh.
        const ch = this.channels().find(c => c.id === chId);
        if (ch?.type === ChannelType.Dm || ch?.type === ChannelType.GroupDm) {
          this.dmLastActivity.update(m => ({
            ...m,
            [chId]: new Date(e.sentAt).getTime(),
          }));
        }

        // Increment unread badge + play a beep for any channel not currently open (not own message).
        const isActive = chId === this.channelSvc.selectedId();
        if (!isActive && e.authorId !== this.auth.currentUser()?.id) {
          this.unreadMap.update(m => ({ ...m, [chId]: (m[chId] ?? 0) + 1 }));
          // Mute silences the beep, unless "only when mentioned" is on and this message @mentions me.
          const mentionsMe = (e.mentions ?? []).includes(this.auth.currentUser()?.id ?? '');
          if (mentionsMe) this.mentionMap.update(m => ({ ...m, [chId]: true }));
          if (this.settings.shouldNotify(mentionsMe)) this.playBeep();
        }
      });

    this.realtime.notificationReceived$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(e => {
        // Respect the mute / "only when mentioned" preference: when muted and the toggle is off, a
        // notification must not surface at all (no badge, no panel entry). Mention & DM survive the
        // toggle; System never does while muted.
        const n = e.notification;
        // The mute rule — including the meeting-reminder exemption — lives in the service.
        if (!this.settings.shouldSurfaceNotification(n.type)) return;

        this.notification.onRealtimeReceived(n);

        const isReminder = n.type === NotificationType.EventReminder;

        // The card in front of the person, because the bell is easy to miss and a reminder
        // read after the meeting started is no reminder at all.
        if (isReminder) this.meetingReminder.set(n);
      });

    // Sidebar typing indicators — track other users typing per channel (auto-expire).
    this.realtime.typingStarted$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(e => {
        if (e.userId !== this.auth.currentUser()?.id) this.addTyping(e.channelId, e.userId);
      });
    this.realtime.typingStopped$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(e => this.removeTyping(e.channelId, e.userId));

    // Removed from (or left, in another tab) a channel. The server has already pulled this connection out
    // of the group; leaving locally too is belt-and-braces. A private channel also disappears from the
    // sidebar — otherwise the join-all effect above would try to re-join it on the next reconnect.
    // Read on another tab/device → clear the badge here too.
    this.realtime.channelRead$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(e => this.clearChannelUnread(e.channelId));

    this.realtime.channelAccessRevoked$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(e => {
        void this.realtime.leaveChannel(e.channelId);
        const ch = this.channels().find(c => c.id === e.channelId);
        // Public channels stay listed (readable without membership) — unless this is a public→private
        // lock-down (nowPrivate), where the non-member can no longer see it.
        if (!ch?.isPrivate && !e.nowPrivate) return;
        this.channels.update(cs => cs.filter(c => c.id !== e.channelId));
        this.channelSvc.updateCache(this.channels());
        this.clearChannelUnread(e.channelId, true);
      });

    // Added to a channel: fetch it and put it in the sidebar straight away. Before this the
    // channel simply did not appear — a private one was not even visible to fetch — so the user
    // had no sign they had been added until they reloaded.
    this.realtime.channelAccessGranted$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(e => {
        if (this.channels().some(c => c.id === e.channelId)) return;

        this.channelSvc.get(e.channelId)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: channel => {
              // Re-checked after the round trip: a second event, or the list reloading, may have
              // added it while this was in flight.
              if (this.channels().some(c => c.id === channel.id)) return;
              this.channels.update(cs => [...cs, channel]);
              this.channelSvc.updateCache(this.channels());
            },
            // Nothing to show if it cannot be read; the next full load will pick it up.
            error: () => { /* ignore */ },
          });
      });
  }

  /** Records a user typing in a channel and schedules auto-clear after 6s of silence. */
  private addTyping(channelId: string, userId: string): void {
    this.typingMap.update(m => {
      const set = new Set(m[channelId] ?? []);
      set.add(userId);
      return { ...m, [channelId]: [...set] };
    });
    const key = `${channelId}|${userId}`;
    clearTimeout(this.typingTimers.get(key));
    this.typingTimers.set(key, setTimeout(() => this.removeTyping(channelId, userId), 6000));
  }

  /** Clears a user's typing state in a channel. */
  private removeTyping(channelId: string, userId: string): void {
    clearTimeout(this.typingTimers.get(`${channelId}|${userId}`));
    this.typingTimers.delete(`${channelId}|${userId}`);
    this.typingMap.update(m => {
      const rest = (m[channelId] ?? []).filter(u => u !== userId);
      const copy = { ...m };
      if (rest.length) copy[channelId] = rest; else delete copy[channelId];
      return copy;
    });
  }
}
