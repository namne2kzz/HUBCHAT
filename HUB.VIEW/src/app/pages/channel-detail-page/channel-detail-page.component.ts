import {
  ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject,
  Injector, OnDestroy, OnInit, signal, ViewChild,
} from '@angular/core';
import { catchError, debounceTime, distinctUntilChanged, map, of, Subject, switchMap, tap } from 'rxjs';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ChannelService } from '../../services/channel.service';
import { MessageService } from '../../services/message.service';
import { RealtimeService } from '../../services/realtime.service';
import { DirectoryService } from '../../services/directory.service';
import { PresenceService } from '../../services/presence.service';
import { AuthService } from '../../services/auth.service';
import { SendQueueService } from '../../core/services/send-queue.service';
import { ChannelDto, ChannelMemberRole, ChannelType } from '../../models/channel.model';
import { MessageDto, PostMessageRequest, ReactionToggle, SearchFilters } from '../../models/message.model';
import { applyReaction, removeReaction } from '../../utils/reaction.util';
import { mergeMessages } from '../../utils/message-merge.util';
import { messageFromRealtime } from '../../utils/realtime-message.util';
import { DirectoryUser } from '../../models/directory.model';
import { MessageListComponent } from '../../components/message-list/message-list.component';
import { MessageInputComponent, ComposerSubmit } from '../../components/message-input/message-input.component';
import { TypingIndicatorComponent } from '../../components/typing-indicator/typing-indicator.component';
import { ThreadPanelComponent } from '../../components/thread-panel/thread-panel.component';
import { ChannelInfoPanelComponent } from '../../components/channel-info-panel/channel-info-panel.component';
import { WelcomePanelComponent } from '../../components/welcome-panel/welcome-panel.component';
import { CallPreviewDialogComponent } from '../../components/call-preview-dialog/call-preview-dialog.component';
import { CallWindowComponent } from '../../components/call-window/call-window.component';
import { CallService } from '../../services/call.service';
import { ToastService } from '../../core/services/toast.service';
import { CallPreviewChoice } from '../../models/call.model';

import { DatePipe, DOCUMENT } from '@angular/common';
import { UserAvatarComponent } from '../../components/user-avatar/user-avatar.component';
import { isGeneratedGroupName } from '../../utils/group-name.util';

@Component({
  selector: 'app-channel-detail-page',
  standalone: true,
  imports: [MessageListComponent, MessageInputComponent, TypingIndicatorComponent, ChannelInfoPanelComponent, ThreadPanelComponent, WelcomePanelComponent, CallPreviewDialogComponent, CallWindowComponent, DatePipe, UserAvatarComponent],
  templateUrl: './channel-detail-page.component.html',
  styleUrl: './channel-detail-page.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChannelDetailPageComponent implements OnInit, OnDestroy {
  // ── Calls ───────────────────────────────────────────────────────────────
  private readonly calls = inject(CallService);
  private readonly toasts = inject(ToastService);

  /** True while the pre-join dialog is open. */
  protected readonly callPreviewOpen = signal(false);
  /** Channel id of a call someone else started that this user has not answered. */
  protected readonly ringingChannelId = signal<string | null>(null);

  /** True when a call is running, so the topbar button reads as active. */
  protected readonly inCall = this.calls.inCall;

  /** True when the open channel is the one being rung. */
  protected readonly isRinging = computed(() => this.ringingChannelId() === this.channelId);

  /**
   * Opens the pre-join dialog, or returns to the call already running.
   *
   * One call at a time: LiveKit holds one room per connection, so joining a second would drop
   * the first without saying so. Pressing Call during a call means "show me the call" when it is
   * this conversation's, and is refused when it is another's.
   */
  protected startCall(): void {
    if (this.calls.inCall()) {
      if (this.calls.room()?.channelId === this.channelId) {
        this.calls.minimised.set(false);
      } else {
        this.toasts.show(`You are already in a call with ${this.calls.room()?.title ?? 'someone'}.`);
      }
      return;
    }
    this.ringingChannelId.set(null);
    this.callPreviewOpen.set(true);
  }

  /**
   * Joins the call with the devices chosen on the pre-join screen.
   * @param choice Devices and mute state.
   */
  protected onJoinCall(choice: CallPreviewChoice): void {
    this.callPreviewOpen.set(false);
    const kind = this.isDirectMessage() ? 'direct' : 'channel';
    void this.calls.join(this.channelId, this.channelTitle(), kind, choice);
  }

  /** Declines a ringing call so the caller stops waiting. */
  protected declineCall(): void {
    const id = this.ringingChannelId();
    this.ringingChannelId.set(null);
    if (id) void this.realtime.declineCall(id);
  }

  /** Exposes the channel-type enum to the template (for the header icon). */
  protected readonly ChannelType = ChannelType;
  // protected: the welcome panel's CTAs call its dialog requests straight from the template.
  protected readonly channelSvc = inject(ChannelService);
  private readonly messageSvc = inject(MessageService);
  private readonly realtime   = inject(RealtimeService);
  private readonly directory  = inject(DirectoryService);
  private readonly presence   = inject(PresenceService);
  private readonly auth       = inject(AuthService);
  private readonly sendQueue  = inject(SendQueueService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector   = inject(Injector);
  private readonly document   = inject(DOCUMENT);

  /** Reference to the message list child — used to call `scrollToMessage`. */
  @ViewChild(MessageListComponent) private messageListRef?: MessageListComponent;

  protected readonly channel      = signal<ChannelDto | null>(null);
  protected readonly messages     = signal<MessageDto[]>([]);
  /** Messages keyed by id, so a quote-reply can render a preview of what it quotes. */
  protected readonly messagesById = computed(() => Object.fromEntries(this.messages().map(m => [m.id, m])));
  /** The message being quote-replied to; null when not replying. */
  protected readonly replyingTo = signal<MessageDto | null>(null);
  /** The message being forwarded (drives the forward dialog); null when closed. */
  protected readonly forwarding = signal<MessageDto | null>(null);
  /** Channels the user can forward into (every channel they are a member of, bar the current one). */
  protected readonly forwardTargets = computed(() =>
    (this.channelSvc.channelsCache() ?? []).filter(c => c.isMember && c.id !== this.channelId));
  protected readonly authors      = signal<Record<string, DirectoryUser>>({});
  /** Channel members offered in the composer's @mention list. */
  protected readonly mentionCandidates = signal<DirectoryUser[]>([]);

  /**
   * The first few members, for the stacked avatars in the header (spec page 3). Reuses the list
   * already loaded for @mentions rather than asking for members a second time.
   */
  protected readonly headerAvatars = computed(() => this.mentionCandidates().slice(0, 3));
  protected readonly loading      = signal(true);

  /**
   * Placeholder bubbles shown while messages load. Fixed rather than random so the skeleton
   * does not reshuffle on every change detection pass.
   */
  protected readonly skeletonRows = [
    { id: 1, me: false, width: 62 },
    { id: 2, me: true,  width: 45 },
    { id: 3, me: false, width: 78 },
    { id: 4, me: false, width: 38 },
    { id: 5, me: true,  width: 56 },
    { id: 6, me: false, width: 70 },
  ];
  protected readonly hasMore      = signal(false);
  /** Channel "…" info modal (About/Members). */
  protected readonly infoOpen = signal(false);
  /** The top-level message whose thread panel is open; null when closed. */
  protected readonly threadRoot = signal<MessageDto | null>(null);
  protected readonly infoTab  = signal<'about' | 'members' | 'files' | 'pinned'>('about');

  /** Pinned messages for this channel, newest-pinned first (CF-10) — drives the topbar count. */
  protected readonly pinnedMessages = signal<MessageDto[]>([]);

  /** True when the open channel is a 1-1 DM — the header then shows a person, not a channel. */
  protected readonly isDirectMessage = computed(() => this.channel()?.type === ChannelType.Dm);

  /** The DM partner's IANA timezone, or '' when unknown — their local time rides on this. */
  private readonly partnerZone = signal('');

  /**
   * The DM partner's local time ("01:03 · Asia/Saigon"), or '' when their zone is unknown.
   * Shown so you can see it is the middle of the night for them before sending (spec page 14).
   */
  protected readonly partnerLocalTime = computed(() => {
    const zone = this.partnerZone();
    if (!zone) return '';
    try {
      const time = new Intl.DateTimeFormat(undefined, {
        hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zone,
      }).format(this.clockTick());
      return `${time} · ${zone.split('/').pop()?.replace(/_/g, ' ')}`;
    } catch {
      return ''; // an unknown zone id is not worth showing a wrong time for
    }
  });

  /** Ticks once a minute so the partner's clock stays right without a timer per render. */
  private readonly clockTick = signal(new Date());

  /** The DM partner's presence as a word, so the dot's colour is never the only signal. */
  /**
   * Dismisses the forward dialog when the overlay itself is clicked. Replaces a
   * stopPropagation handler on the dialog, which the linter read (fairly) as an
   * interactive element no keyboard user could reach.
   * @param e The click.
   */
  protected onForwardBackdrop(e: MouseEvent): void {
    if ((e.target as HTMLElement).classList.contains('fwd-overlay')) this.forwarding.set(null);
  }

  protected partnerPresenceLabel(): string {
    const id = this.channel()?.otherUserId;
    switch (id ? this.presence.getStatus(id) : 'Offline') {
      case 'Online':       return 'Active';
      case 'Away':         return 'Away';
      case 'DoNotDisturb': return 'Do not disturb';
      default:             return 'Offline';
    }
  }

  /** Presence dot class for the DM partner. */
  protected partnerPresence(): string {
    const id = this.channel()?.otherUserId;
    switch (id ? this.presence.getStatus(id) : 'Offline') {
      case 'Online':       return 'presence-online';
      case 'Away':         return 'presence-away';
      case 'DoNotDisturb': return 'presence-dnd';
      default:             return 'presence-offline';
    }
  }

  /** In a DM, the other participant's read point in ms — the "Seen" receipt (CF-15); 0 when none/not a DM. */
  protected readonly otherReadAtMs = signal(0);

  /**
   * The viewer's own read point in ms when this channel was opened — drives the "New" divider and the
   * "N new" jump button. Captured once on open and deliberately NOT updated as they read on, so the
   * divider stays put instead of sliding away under the cursor.
   */
  protected readonly myReadAtMs = signal(0);
  /** The DM "Seen" marker to pass to the message list: 0 unless this is a DM with a read point. */
  protected readonly seenAtMs = computed(() => {
    const c = this.channel();
    const isDm = c?.type === ChannelType.Dm || c?.type === ChannelType.GroupDm;
    return isDm ? this.otherReadAtMs() : 0;
  });

  // ── In-channel search ───────────────────────────────────────────────────
  protected readonly searchMode  = signal(false);
  protected readonly searchQuery = signal('');

  /** Active search filters (spec page 2, note 2): From · Has file · Date. */
  protected readonly searchFilters = signal<SearchFilters>({});

  /** Index of the highlighted result for ↑/↓/Enter navigation; -1 when nothing is selected. */
  protected readonly searchCursor = signal(-1);

  /** True when any filter is narrowing the search — a blank term still searches then. */
  protected hasSearchFilter(): boolean {
    const f = this.searchFilters();
    return !!f.fromUserId || f.hasFile !== undefined || !!f.after;
  }

  /** Runs the search for a term under the current filters, or clears when there is nothing to ask. */
  private runSearch(q: string) {
    if (q.length === 0 && !this.hasSearchFilter()) return of([] as MessageDto[]);
    return this.messageSvc.search(this.channelId, q, this.searchFilters())
      .pipe(catchError(() => of([] as MessageDto[])));
  }

  /** Stores results, resets the keyboard cursor and resolves the authors shown on each row. */
  private applySearchResults(results: MessageDto[]): void {
    this.searchResults.set(results);
    this.searching.set(false);
    this.searchCursor.set(results.length ? 0 : -1);
    this.resolveAuthors(results);
  }

  /**
   * Toggles a search filter and re-runs the search.
   * @param patch Fields to change; pass undefined to clear one.
   */
  protected setSearchFilter(patch: Partial<SearchFilters>): void {
    this.searchFilters.update(f => {
      const next = { ...f, ...patch };
      // An explicit undefined means "clear", which spreading alone would not do.
      for (const k of Object.keys(patch) as (keyof SearchFilters)[]) {
        if (patch[k] === undefined) delete next[k];
      }
      return next;
    });
    this.searchInput$.next(this.searchQuery());
  }

  /** ISO instant seven days ago — the "Last 7 days" chip's lower bound. */
  protected lastWeekIso(): string {
    return new Date(Date.now() - 7 * 24 * 60 * 60_000).toISOString();
  }

  /** Clears every search filter and re-runs the query. */
  protected clearSearchFilters(): void {
    this.searchFilters.set({});
    this.searchInput$.next(this.searchQuery());
  }

  /** True when a given filter chip is on, so the chip can show its state. */
  protected isFilterOn(key: keyof SearchFilters): boolean {
    return this.searchFilters()[key] !== undefined;
  }

  /**
   * ↑/↓ move through results, Enter opens the highlighted one, Esc closes search
   * (spec page 2, note 4).
   * @param e The key event from the search input.
   */
  protected onSearchKeydown(e: KeyboardEvent): void {
    const results = this.searchResults();
    if (e.key === 'Escape') { e.preventDefault(); this.toggleSearch(); return; }
    if (!results.length) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.searchCursor.update(i => (i + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      this.searchCursor.update(i => (i - 1 + results.length) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const picked = results[this.searchCursor()];
      if (picked) this.scrollToMessage(picked.id);
    }
  }

  /** Id of the message that should flash-highlight after a search result click. */
  protected readonly highlightedMessageId = signal<string | null>(null);

  /**
   * Messages matching the current search query.
   * Non-empty only when search mode is active and a query has been typed.
   */
  /** Server search results for the current query; loaded (debounced) as the user types. */
  protected readonly searchResults = signal<MessageDto[]>([]);
  /** True while a search request is in flight. */
  protected readonly searching = signal(false);
  /** Pushes each keystroke; debounced into one search call. */
  private readonly searchInput$ = new Subject<string>();

  /** Current user's id — passed to message-list for own-message highlighting. */
  protected readonly currentUserId = computed(() => this.auth.currentUser()?.id ?? '');

  /** The viewer's display name, for the welcome screen's greeting. */
  protected readonly currentUserName = computed(() => this.auth.currentUser()?.fullName ?? '');

  /** Unread per channel, shared via ChannelService — the welcome screen's summary reads it. */
  protected readonly unreadMap = this.channelSvc.unreadMap;

  /**
   * Opens a channel from the welcome screen.
   * @param channelId Channel to open.
   */
  protected openChannelById(channelId: string): void {
    this.channelSvc.selectChannel(channelId);
    this.channelSvc.showChatPane();
  }

  /** Whether a channel is currently selected (drives the empty state). */
  protected readonly hasSelection = computed(() => !!this.channelSvc.selectedId());

  /**
   * Whether the current user may post/react in the open channel. Public channels are readable by
   * any repo member, but sending requires membership — non-members see a "join" bar instead of
   * the composer (mirrors the backend, which returns 403 on post/react for non-members).
   */
  protected readonly canPost = computed(() => {
    const c = this.channel();
    return !!c && c.isMember && !c.isArchived; // archived channels are read-only
  });

  /**
   * Whether the viewer may moderate (delete anyone's message). Owner/Admin of the channel; the server also
   * accepts a ManageChannels holder, but the sidebar only knows the channel role, so this is the visible subset.
   */
  protected readonly canModerate = computed(() => {
    const r = this.channel()?.myRole;
    return r === ChannelMemberRole.Owner || r === ChannelMemberRole.Admin;
  });
  /** True while a join request is in flight (disables the Join button). */
  protected readonly joining = signal(false);

  /**
   * Display title for the channel header. For DMs this is the other participant's name
   * (the stored channel name is an internal "dm-{id}-{id}" slug); channels use their name.
   */
  protected readonly channelTitle = computed(() => {
    const ch = this.channel();
    if (!ch) return '';
    // A group somebody named keeps that name; the placeholder is an id, not a label.
    if (ch.type === ChannelType.GroupDm && !isGeneratedGroupName(ch.name)) return ch.name;
    // Group DM: join member names (everyone but me).
    if (ch.type === ChannelType.GroupDm && ch.groupMemberIds?.length) {
      const me = this.currentUserId();
      const names = ch.groupMemberIds.filter(id => id !== me).map(id => this.authors()[id]?.name ?? '…');
      return names.length ? names.join(', ') : ch.name;
    }
    if (ch.type === ChannelType.Dm && ch.otherUserId) {
      return this.authors()[ch.otherUserId]?.name ?? ch.name;
    }
    return ch.name;
  });

  channelId = '';
  private cursor: string | null = null;
  private typingTimer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit(): void {
    // Subscribe to realtime ONCE — all filters read this.channelId at event time.
    this.subscribeRealtime();
    this.subscribeCalls();
    this.subscribeReadTracking();
    this.subscribeNetwork();
    // Bring back anything a previous session left unsent; deliberately unawaited so a slow or
    // blocked IndexedDB never delays first paint.
    void this.restoreQueue();

    // One timer for the partner's clock, not one per render. A minute is the display precision.
    const clock = setInterval(() => this.clockTick.set(new Date()), 60_000);
    this.destroyRef.onDestroy(() => clearInterval(clock));

    // Full-history search runs server-side (not just loaded messages). Debounced so typing is cheap;
    // switchMap drops a stale request when a newer keystroke arrives.
    this.searchInput$.pipe(
      map(q => q.trim()),
      distinctUntilChanged(),
      debounceTime(250),
      tap(q => this.searching.set(q.length > 0 || this.hasSearchFilter())),
      switchMap(q => this.runSearch(q)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(results => this.applySearchResults(results));

    // The open channel is app state (ChannelService.selectedId), not a URL param — the URL
    // stays /{orgAlias}/channels. React to selection changes to load the chosen channel.
    toObservable(this.channelSvc.selectedId, { injector: this.injector })
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe(id => id ? this.switchToId(id) : this.resetToEmpty());
  }

  async ngOnDestroy(): Promise<void> {
    clearTimeout(this.typingTimer ?? undefined);
    // NOTE: do NOT leaveChannel here — the shell keeps the connection joined to every channel
    // so the sidebar can show unread counts + typing for non-open channels.
    if (this.channelId) await this.realtime.stopTyping(this.channelId);
  }

  protected loadMore(): void {
    if (!this.hasMore() || !this.cursor) return;
    this.messageSvc.list(this.channelId, this.cursor).subscribe(page => {
      this.messages.update(prev => mergeMessages(prev, page.items, 'replace'));
      this.cursor = page.nextCursor;
      this.hasMore.set(page.nextCursor !== null);
      this.resolveAuthors(page.items);
    });
  }

  /**
   * Adds the viewer's reaction, or removes it when they already have that emoji. Optimistic: the chip
   * changes at once and is rolled back if the API refuses. The realtime echo of this same change is a
   * no-op (applyReaction/removeReaction ignore what is already there).
   * @param t Message and emoji clicked.
   */
  protected onToggleReaction(t: ReactionToggle): void {
    const me = this.currentUserId();
    const msg = this.messages().find(m => m.id === t.messageId);
    if (!me || !msg) return;

    const had = msg.reactions.some(r => r.userId === me && r.emoji === t.emoji);
    const apply  = (fn: typeof applyReaction) =>
      this.messages.update(prev => prev.map(m => fn(m, t.messageId, me, t.emoji)));

    apply(had ? removeReaction : applyReaction);
    const call = had ? this.messageSvc.unreact(t.messageId, t.emoji) : this.messageSvc.react(t.messageId, t.emoji);
    call.subscribe({ error: () => apply(had ? applyReaction : removeReaction) });
  }

  /**
   * Edits a message after confirming the new body differs. Optimistic swap, rolled back if the server refuses
   * (e.g. the edit window passed).
   * @param e The message id and new body from the list.
   */
  protected onEditMessage(e: { messageId: string; body: string }): void {
    const body = e.body.trim();
    const current = this.messages().find(m => m.id === e.messageId);
    if (!current || !body || body === current.body) return;

    const prevBody = current.body;
    this.messages.update(prev => prev.map(m => m.id === e.messageId ? { ...m, body, editedAt: new Date().toISOString() } : m));
    this.messageSvc.edit(e.messageId, body).subscribe({
      next: saved => this.messages.update(prev => prev.map(m => m.id === saved.id ? saved : m)),
      error: () => this.messages.update(prev => prev.map(m => m.id === e.messageId ? { ...m, body: prevBody, editedAt: current.editedAt } : m)),
    });
  }

  /**
   * Deletes a message to a tombstone. Optimistic, rolled back on failure.
   * @param messageId Message id.
   */
  protected onDeleteMessage(messageId: string): void {
    const before = this.messages();
    this.messages.update(prev => prev.map(m =>
      m.id === messageId ? { ...m, isDeleted: true, body: '', reactions: [], attachments: [], editedAt: null } : m));
    this.messageSvc.delete(messageId).subscribe({ error: () => this.messages.set(before) });
  }

  /** Pins/unpins a message (optimistic, rolled back on failure). @param e Message id + desired state. */
  protected onTogglePin(e: { messageId: string; pin: boolean }): void {
    const beforeMsgs = this.messages();
    const beforePinned = this.pinnedMessages();
    this.messages.update(prev => prev.map(m => m.id === e.messageId ? { ...m, isPinned: e.pin } : m));
    this.applyPinToBar(e.messageId, e.pin);
    const call = e.pin ? this.messageSvc.pin(e.messageId) : this.messageSvc.unpin(e.messageId);
    call.subscribe({ error: () => { this.messages.set(beforeMsgs); this.pinnedMessages.set(beforePinned); } });
  }

  /** Jumps to the message a file, link or pin belongs to. @param messageId Message id. */
  protected jumpToAttachment(messageId: string): void {
    this.scrollToMessage(messageId);
  }

  /** Adds/removes a message in the pinned bar (newest-pinned first). @param messageId Message id. @param pin Whether it is now pinned. */
  private applyPinToBar(messageId: string, pin: boolean): void {
    if (!pin) {
      this.pinnedMessages.update(list => list.filter(m => m.id !== messageId));
      return;
    }
    if (this.pinnedMessages().some(m => m.id === messageId)) return;
    const msg = this.messages().find(m => m.id === messageId);
    if (msg) this.pinnedMessages.update(list => [{ ...msg, isPinned: true }, ...list]);
  }

  /** Opens the thread panel for a message. @param messageId Top-level message id. */
  protected openThread(messageId: string): void {
    const root = this.messages().find(m => m.id === messageId);
    if (!root) return;
    // One panel at a time (spec page 15, note 4): Details and Thread are the same width and
    // together left the chat about 240px on a 1280px screen.
    this.infoOpen.set(false);
    this.threadRoot.set(root);
  }

  /** Updates the thread summary on the root message after a reply is posted. @param e parentId + new count. */
  protected onReplyCountChanged(e: { parentId: string; count: number }): void {
    this.messages.update(prev => prev.map(m =>
      m.id === e.parentId ? { ...m, replyCount: e.count, lastReplyAt: new Date().toISOString() } : m));
    // Keep the open panel's root in sync so its header count updates too.
    this.threadRoot.update(r => r && r.id === e.parentId ? { ...r, replyCount: e.count } : r);
  }

  /** Sends a composed message (Markdown). @param payload Composer output. */
  protected sendMessage(payload: ComposerSubmit): void {
    const hasAttachments = (payload.attachments?.length ?? 0) > 0;
    if (!payload.body.trim() && !hasAttachments) return; // nothing to send
    clearTimeout(this.typingTimer ?? undefined);
    this.realtime.stopTyping(this.channelId);
    const replyToId = this.replyingTo()?.id;
    this.replyingTo.set(null);
    this.postMessage({
      body: payload.body, format: payload.format, mentionedUserIds: payload.mentionedUserIds, replyToId,
      attachments: payload.attachments,
    });
  }

  /**
   * Posts a message optimistically: the bubble appears at once as 'sending', is replaced by the server's
   * copy on success, and is left in place as 'failed' with a Retry action otherwise — so a send that
   * does not reach the server is visible instead of silently vanishing.
   * @param req The message to post.
   * @param targetChannelId Channel to post into; defaults to the open one. A flush after a reload
   *   replays messages for channels the user is not currently looking at.
   */
  private postMessage(req: PostMessageRequest, targetChannelId?: string): void {
    const channelId = targetChannelId ?? this.channelId;
    // The pending row carries the idempotency key as its id, so a Retry reuses the same key and a send
    // the server did commit (but whose response was lost) comes back as the original message, not a copy.
    const clientMessageId = req.clientMessageId ?? crypto.randomUUID();
    const pending: MessageDto = {
      id: clientMessageId, channelId, parentId: null, replyToId: req.replyToId ?? null,
      forwardedFromId: null, authorId: this.currentUserId(), body: req.body, format: req.format,
      mentions: req.mentionedUserIds ?? [], reactions: [], attachments: [], editedAt: null,
      createdAt: new Date().toISOString(), sendState: 'sending',
    };
    if (channelId === this.channelId) {
      this.messages.update(prev => mergeMessages(prev, [pending], 'replace'));
    }

    const full: PostMessageRequest = { ...req, clientMessageId };
    this.failedSends.set(clientMessageId, full);
    if (!this.queuedAt.has(clientMessageId)) this.queuedAt.set(clientMessageId, Date.now());
    // Persisted before the request, not after it fails: a tab closed mid-flight would otherwise
    // lose the message too, and the idempotency key makes a redundant replay harmless.
    void this.sendQueue.save({
      clientMessageId, channelId, authorId: this.currentUserId(),
      request: full, queuedAt: this.queuedAt.get(clientMessageId) ?? Date.now(),
    });

    this.messageSvc.send(channelId, full).subscribe({
      next: msg => {
        this.failedSends.delete(clientMessageId);
        this.queuedAt.delete(clientMessageId);
        void this.sendQueue.remove(clientMessageId);
        // Channel-independent: the row must be cleared from the store even if the user has
        // since navigated away, or it would be replayed on the next reload.
        if (channelId !== this.channelId) return;
        this.messages.update(prev => mergeMessages(prev.filter(m => m.id !== clientMessageId), [msg], 'replace'));
        this.resolveAuthors([msg]);
      },
      error: () => {
        if (channelId !== this.channelId) return;
        // Offline is not a failure the user has to act on — it is a wait. Queued messages go out
        // in order as soon as the network is back (spec page 17, note 3).
        const state = this.isOffline() ? 'queued' as const : 'failed' as const;
        this.messages.update(prev =>
          prev.map(m => (m.id === clientMessageId ? { ...m, sendState: state } : m)));
      },
    });
  }

  /** Requests still unsent, keyed by the pending row's id, so Retry can post them again unchanged. */
  private readonly failedSends = new Map<string, PostMessageRequest>();

  /**
   * When each pending send was first queued, so a retry keeps its original age and a message that
   * keeps failing still expires instead of resetting its clock on every attempt. Kept out of
   * {@link PostMessageRequest} because that type is posted verbatim as the request body.
   */
  private readonly queuedAt = new Map<string, number>();

  /** True while the browser reports no network — queued sends wait instead of showing an error. */
  private isOffline(): boolean {
    return this.document.defaultView?.navigator.onLine === false;
  }

  /**
   * Re-sends everything queued while offline, oldest first, so the channel reads in the order it
   * was typed. Each send keeps its original idempotency key, so anything the server already took
   * comes back as the original message rather than a duplicate.
   */
  private async flushQueue(): Promise<void> {
    // Driven by the persisted queue, not the rendered rows: after a reload the queue spans every
    // channel, and only the open one has bubbles to iterate.
    const authorId = this.currentUserId();
    const entries = authorId ? await this.sendQueue.list(authorId) : [];

    // Oldest first so the channel reads in the order it was typed.
    const pending = entries.length
      ? entries
      : this.messages()
          .filter(m => m.sendState === 'queued')
          .map(m => ({ clientMessageId: m.id, channelId: m.channelId }));

    for (const e of pending) {
      const req = this.failedSends.get(e.clientMessageId);
      if (!req) continue;
      this.failedSends.delete(e.clientMessageId);
      this.messages.update(prev => prev.filter(x => x.id !== e.clientMessageId));
      this.postMessage(req, e.channelId);
    }
  }

  /**
   * Re-sends a message that failed, reusing its original idempotency key.
   * @param pendingId Id of the failed pending row.
   */
  protected retrySend(pendingId: string): void {
    const req = this.failedSends.get(pendingId);
    if (!req) return;
    this.failedSends.delete(pendingId);
    this.messages.update(prev => prev.filter(m => m.id !== pendingId));
    this.postMessage(req);
  }

  /**
   * Drops a failed message without sending it.
   * @param pendingId Id of the failed pending row.
   */
  protected discardSend(pendingId: string): void {
    this.failedSends.delete(pendingId);
    this.queuedAt.delete(pendingId);
    void this.sendQueue.remove(pendingId);
    this.messages.update(prev => prev.filter(m => m.id !== pendingId));
  }

  /** Returns to the channel list on a phone (no effect on wider screens, where the button is hidden). */
  protected backToList(): void { this.channelSvc.showListPane(); }

  /** Starts a quote-reply to a message. @param messageId Message to quote. */
  protected startReply(messageId: string): void {
    const m = this.messages().find(x => x.id === messageId);
    if (m) this.replyingTo.set(m);
  }

  /** Cancels the pending quote-reply. */
  protected cancelReply(): void { this.replyingTo.set(null); }

  /** Opens the forward dialog for a message. @param messageId Message to forward. */
  protected startForward(messageId: string): void {
    const m = this.messages().find(x => x.id === messageId);
    if (!m) return;
    this.forwarding.set(m);
    // Resolve DM-target partner names so the list shows people, not "dm-…" slugs.
    const known = this.authors();
    const missing = [...new Set(
      this.forwardTargets()
        .filter(c => (c.type === ChannelType.Dm || c.type === ChannelType.GroupDm) && c.otherUserId)
        .map(c => c.otherUserId!)
        .filter(id => !known[id]),
    )];
    if (missing.length) {
      this.directory.getUsers(missing).subscribe({
        next: users => this.authors.update(a => ({ ...a, ...Object.fromEntries(users.map(u => [u.id, u])) })),
        error: () => { /* fall back to "Direct message" */ },
      });
    }
  }

  /** Forwards the pending message into a channel, then closes the dialog. @param targetChannelId Destination. */
  protected doForward(targetChannelId: string): void {
    const src = this.forwarding();
    if (!src) return;
    this.messageSvc.forward(src.id, targetChannelId).subscribe({ next: () => this.forwarding.set(null), error: () => this.forwarding.set(null) });
  }

  /** A short preview of a message for the reply bar / forward dialog. @param m The message. */
  protected shortPreview(m: MessageDto): string {
    return m.body.length > 90 ? m.body.slice(0, 90) + '…' : m.body;
  }

  /** Joins the open (public) channel so the current user can post; swaps the join bar for the composer. */
  protected join(): void {
    const ch = this.channel();
    if (!ch || this.joining()) return;
    this.joining.set(true);
    this.channelSvc.join(ch.id).subscribe({
      next: () => {
        this.channel.update(c => (c ? { ...c, isMember: true, memberCount: c.memberCount + 1 } : c));
        this.realtime.joinChannel(ch.id);
        this.joining.set(false);
      },
      error: () => this.joining.set(false),
    });
  }

  /**
   * Called on every keystroke in the composer.
   * Broadcasts typing start and schedules a stop after 2 s of idle.
   */
  protected onTyping(): void {
    this.realtime.startTyping(this.channelId);
    clearTimeout(this.typingTimer ?? undefined);
    this.typingTimer = setTimeout(() => this.realtime.stopTyping(this.channelId), 2_000);
  }

  /**
   * Opens the Details panel on a given tab. Always opens: the callers are the channel title,
   * the member pill and the pinned count, each of which means "show me this".
   * @param tab The tab to show.
   */
  protected openInfo(tab: 'about' | 'members' | 'files' | 'pinned'): void {
    this.infoTab.set(tab);
    this.infoOpen.set(true);
  }

  /**
   * Toggles the Details panel from the topbar button. Separate from {@link openInfo} because this
   * one is a toggle with aria-expanded — pressing it again has to close the panel.
   */
  protected toggleInfo(): void {
    if (this.infoOpen()) { this.infoOpen.set(false); return; }
    this.infoTab.set('about');
    this.infoOpen.set(true);
  }

  /** Updates the header member count when the members panel adds/removes someone. @param n New count. */
  protected onMemberCount(n: number): void {
    this.channel.update(c => c ? { ...c, memberCount: n } : c);
  }

  /** Applies a topic edit from the info modal to the local channel copy. @param topic New topic. */
  protected onTopicChanged(topic: string): void {
    this.channel.update(c => c ? { ...c, topic } : c);
  }

  /**
   * Reflects a rename immediately.
   *
   * The sidebar reads the channel cache rather than this page, so patching only the local
   * signal would rename the header and leave the list showing the old name until a reload.
   * @param name The new group name.
   */
  protected onRenamed(name: string): void {
    this.channel.update(c => c ? { ...c, name } : c);

    const cached = this.channelSvc.channelsCache();
    if (cached) {
      this.channelSvc.updateCache(
        cached.map(c => (c.id === this.channelId ? { ...c, name } : c)));
    }
  }

  /** Called after leaving the channel from the info modal — closes it and clears the selection. */
  protected onChannelLeft(): void {
    this.infoOpen.set(false);
    this.channelSvc.selectChannel('');
  }

  /** After joining from the info panel: mark membership so the composer replaces the join bar. */
  protected onChannelJoined(): void {
    this.infoOpen.set(false);
    this.channel.update(c => (c ? { ...c, isMember: true, memberCount: c.memberCount + 1 } : c));
    this.realtime.joinChannel(this.channelId);
  }

  /** After an owner switches visibility: reflect the new type/icon in the header. @param isPrivate New visibility. */
  protected onVisibilityChanged(isPrivate: boolean): void {
    this.channel.update(c => (c
      ? { ...c, isPrivate, type: isPrivate ? ChannelType.Private : ChannelType.Public }
      : c));
  }

  /** After ownership is transferred away: refetch the channel so the caller's demoted role (Admin) is reflected. */
  protected onOwnershipTransferred(): void {
    this.loadChannel();
  }

  /** Reflects archive/reopen in the header (archived channels hide the composer via canPost). @param archived New state. */
  protected onArchivedChanged(archived: boolean): void {
    this.channel.update(c => (c ? { ...c, isArchived: archived } : c));
  }

  /** Toggles in-channel search mode; clears the query when closing. */
  protected toggleSearch(): void {
    this.searchMode.update(v => !v);
    if (!this.searchMode()) {
      this.searchQuery.set('');
      this.searchResults.set([]);
      this.searchFilters.set({});
      this.searchCursor.set(-1);
      this.searchInput$.next('');
    }
  }

  /** Updates the search query from native input event. @param event Native input event. */
  protected onSearchInput(event: Event): void {
    const q = (event.target as HTMLInputElement).value;
    this.searchQuery.set(q);
    this.searchInput$.next(q);
  }

  /**
   * Scrolls the message list to the given message and briefly highlights its bubble.
   * Called when the user clicks a result in the search results panel.
   * @param id Message id to jump to.
   */
  protected scrollToMessage(id: string): void {
    this.highlightedMessageId.set(id);
    this.messageListRef?.scrollToMessage(id);
    // Remove the highlight class after the animation completes (1.8 s).
    setTimeout(() => this.highlightedMessageId.set(null), 2_000);
  }

  /**
   * Display name for a message author, used by the search results panel.
   * Falls back to a short id prefix when the profile has not yet been resolved.
   * @param authorId Author user id.
   */
  protected authorName(authorId: string): string {
    return this.authors()[authorId]?.name ?? `User ${authorId.slice(0, 8)}`;
  }

  /**
   * Human label for a forward target: "#channel" for a channel, or the partner's name for a DM
   * (the stored DM name is an internal "dm-…" slug, never shown to the user).
   * @param ch The candidate channel.
   * @returns The label to display in the forward list.
   */
  protected targetLabel(ch: ChannelDto): string {
    if (ch.type === ChannelType.Dm || ch.type === ChannelType.GroupDm) {
      const name = ch.otherUserId ? this.authors()[ch.otherUserId]?.name : null;
      return name ?? 'Direct message';
    }
    return `#${ch.name}`;
  }

  /**
   * Splits a message body around the first occurrence of the query so the
   * search results panel can render the matching segment in a highlight `<mark>`.
   * Pre/post segments are trimmed for compact display.
   * Returns null if the query is not found (should not happen in practice).
   * @param text  Full message body.
   * @param query Active search query.
   */
  protected highlightParts(
    text: string,
    query: string,
  ): { pre: string; match: string; post: string } | null {
    const q   = query.toLowerCase();
    const idx = text.toLowerCase().indexOf(q);
    if (idx === -1) return null;
    const pre   = idx > 35 ? '…' + text.slice(idx - 25, idx) : text.slice(0, idx);
    const match = text.slice(idx, idx + query.length);
    const rest  = text.slice(idx + query.length);
    const post  = rest.length > 60 ? rest.slice(0, 60) + '…' : rest;
    return { pre, match, post };
  }

  // ── Private ──────────────────────────────────────────────────────────────

  /** Switches to a channel by id (selection-driven). @param id Channel id. */
  private switchToId(id: string): void {
    // Keep the previous channel joined (shell manages group membership for sidebar unread/typing).
    this.resetState();
    this.loading.set(true);
    this.initChannel(id);
  }

  /** Clears to the "no channel selected" empty state. */
  private resetToEmpty(): void {
    this.resetState();
    this.channelId = '';
    this.loading.set(false);
  }

  /** Resets per-channel view state (messages, panels, search). */
  private resetState(): void {
    clearTimeout(this.typingTimer ?? undefined);
    this.messages.set([]);
    this.mentionCandidates.set([]);
    this.channel.set(null);
    this.cursor = null;
    this.hasMore.set(false);
    this.infoOpen.set(false);
    this.searchMode.set(false);
    this.searchQuery.set('');
    this.pinnedMessages.set([]);
    this.otherReadAtMs.set(0);
    this.myReadAtMs.set(0);
    this.partnerZone.set('');
  }

  private initChannel(id: string): void {
    this.channelId = id;
    this.loadChannel();
    this.loadMessages();
    this.loadMentionCandidates();
    this.loadPinned();
    this.realtime.joinChannel(id);
  }

  /** Loads the channel's pinned messages for the top pinned bar (CF-10). */
  private loadPinned(): void {
    const channelId = this.channelId;
    this.messageSvc.listPinned(channelId).subscribe({
      next: pinned => { if (channelId === this.channelId) { this.pinnedMessages.set(pinned); this.resolveAuthors(pinned); } },
      error: () => { /* non-critical: the bar just stays empty */ },
    });
  }

  /**
   * Loads the channel's members as @mention suggestions (minus the current user). Members only: the server
   * drops mentions of non-members in private channels, so offering them would promise a notification
   * that never goes out.
   */
  private loadMentionCandidates(): void {
    const channelId = this.channelId;
    const me = this.auth.currentUser()?.id;
    this.channelSvc.listMembers(channelId).pipe(
      switchMap(members => {
        // CF-15: seed the DM "Seen" marker from the other member's current read point.
        if (channelId === this.channelId) {
          const other = members.find(m => m.userId !== me);
          this.otherReadAtMs.set(other?.lastReadAt ? Date.parse(other.lastReadAt) : 0);
          const mine = members.find(m => m.userId === me);
          this.myReadAtMs.set(mine?.lastReadAt ? Date.parse(mine.lastReadAt) : 0);
        }
        const ids = members.map(m => m.userId).filter(id => id !== me);
        return ids.length ? this.directory.getUsers(ids) : of([] as DirectoryUser[]);
      }),
    ).subscribe({
      next: users => { if (channelId === this.channelId) this.mentionCandidates.set(users); },
      error: () => { /* no suggestions — typing @ simply shows nothing */ },
    });
  }

  private loadChannel(): void {
    this.channelSvc.get(this.channelId).subscribe(ch => {
      this.channel.set(ch);
      // Resolve participant names for the header title: a group DM needs all members, a 1-1 DM
      // just the other person.
      if (ch.type === ChannelType.GroupDm && ch.groupMemberIds?.length) {
        this.resolveAuthors(ch.groupMemberIds.map(id => ({ authorId: id } as MessageDto)));
      } else if (ch.type === ChannelType.Dm && ch.otherUserId) {
        this.resolveAuthors([{ authorId: ch.otherUserId } as MessageDto]);
        this.directory.getUserTimezone(ch.otherUserId)
          .subscribe(zone => this.partnerZone.set(zone ?? ''));
      }
    });
  }

  private loadMessages(): void {
    this.messageSvc.list(this.channelId).subscribe(page => {
      // Merge rather than set: a realtime push can land between the query and its response.
      this.messages.update(prev => mergeMessages(prev, page.items, 'replace'));
      this.cursor = page.nextCursor;
      this.hasMore.set(page.nextCursor !== null);
      this.loading.set(false);
      this.resolveAuthors(page.items);
    });
  }

  /** Page size for reconnect catch-up (the API maximum). */
  private static readonly CatchUpPageSize = 100;

  /** Beyond this many catch-up pages the gap is so large that a fresh first page is cheaper. */
  private static readonly CatchUpMaxPages = 5;

  /**
   * Recovers what was pushed while the connection was down. SignalR's Redis backplane does not store
   * messages, so anything sent during the gap is simply gone from the realtime stream.
   * Re-joins the group FIRST: from that moment new messages arrive by push, and everything before it is
   * covered by the fetch — fetching first would leave a window between the two where messages fall through.
   */
  private async catchUp(): Promise<void> {
    const channelId = this.channelId;
    if (!channelId) return;

    await this.realtime.joinChannel(channelId).catch(() => { /* the shell retries joins on reconnect */ });

    const newest = this.messages().at(-1);
    if (!newest) { this.loadMessages(); return; }
    this.fetchAfter(channelId, newest.id, 1);
  }

  /** One catch-up page; recurses until caught up, falls back to a reload when the gap is too large or the anchor is gone. */
  private fetchAfter(channelId: string, afterId: string, page: number): void {
    this.messageSvc.listAfter(channelId, afterId, ChannelDetailPageComponent.CatchUpPageSize).subscribe({
      next: items => {
        if (channelId !== this.channelId) return; // user switched channel meanwhile
        this.messages.update(prev => mergeMessages(prev, items, 'replace'));
        this.resolveAuthors(items);
        if (items.length < ChannelDetailPageComponent.CatchUpPageSize) return; // caught up
        if (page >= ChannelDetailPageComponent.CatchUpMaxPages) { this.reloadMessages(); return; }
        this.fetchAfter(channelId, items[items.length - 1].id, page + 1);
      },
      // 404 = anchor unknown to the server (e.g. a stale stub); any failure → start over from the newest page.
      error: () => { if (channelId === this.channelId) this.reloadMessages(); },
    });
  }

  /** Drops the timeline and loads the newest page again. */
  private reloadMessages(): void {
    this.messages.set([]);
    this.cursor = null;
    this.hasMore.set(false);
    this.loadMessages();
  }

  /** Flushes anything typed while offline as soon as the browser reports a network again. */
  private subscribeNetwork(): void {
    const view = this.document.defaultView;
    if (!view) return;
    const onOnline = () => this.flushQueue();
    view.addEventListener('online', onOnline);
    this.destroyRef.onDestroy(() => view.removeEventListener('online', onOnline));
  }

  /**
   * Restores sends that outlived a reload, so "will send when online" survives closing the tab.
   *
   * Entries for the open channel reappear as queued bubbles; those for other channels are held in
   * memory only, and go out on the next flush without the user having to visit each one.
   */
  private async restoreQueue(): Promise<void> {
    const authorId = this.currentUserId();
    if (!authorId) return;

    const entries = await this.sendQueue.list(authorId);
    if (!entries.length) return;

    for (const e of entries) {
      this.failedSends.set(e.clientMessageId, e.request);
      this.queuedAt.set(e.clientMessageId, e.queuedAt);
    }

    // Only the open channel has a timeline to draw into; the rest flush unseen, which is why
    // flushQueue works from failedSends rather than from the rendered rows.
    const mine = entries.filter(e => e.channelId === this.channelId);
    if (mine.length) {
      const rows: MessageDto[] = mine.map(e => ({
        id: e.clientMessageId, channelId: e.channelId, parentId: null,
        replyToId: e.request.replyToId ?? null, forwardedFromId: null, authorId,
        body: e.request.body, format: e.request.format, mentions: e.request.mentionedUserIds ?? [],
        reactions: [], attachments: [], editedAt: null,
        createdAt: new Date(e.queuedAt).toISOString(), sendState: 'queued',
      }));
      this.messages.update(prev => mergeMessages(prev, rows, 'replace'));
    }

    if (!this.isOffline()) this.flushQueue();
  }

  /** Nudged whenever the newest visible message may have changed; debounced into one markRead call. */
  private readonly readTrigger = new Subject<void>();

  /** Last read point sent per channel, so an unchanged timeline does not re-post. */
  private lastSentRead: Record<string, string> = {};

  /**
   * Persists the read point server-side so unread badges survive reloads and sync across devices.
   * Debounced (a burst of messages = one call), only for members (the API refuses others), and only while
   * the tab is visible — a background tab has not been "read".
   */
  private subscribeReadTracking(): void {
    this.readTrigger.pipe(debounceTime(800), takeUntilDestroyed(this.destroyRef)).subscribe(() => this.markRead());

    const onVisible = () => { if (this.document.visibilityState === 'visible') this.readTrigger.next(); };
    this.document.addEventListener('visibilitychange', onVisible);
    this.destroyRef.onDestroy(() => this.document.removeEventListener('visibilitychange', onVisible));

    // Any change to the newest message (load, send, realtime, catch-up) is a reason to re-check.
    effect(() => {
      // Read, don't use: these register the effect's dependencies.
      void this.messages().at(-1)?.id;
      void this.canPost();
      this.readTrigger.next();
    }, { injector: this.injector });

    // A global search result asked for a specific message. It may be older than the first page, so
    // this runs on every messages() change until the row exists or the history runs out.
    effect(() => {
      const wanted = this.channelSvc.requestedMessageId();
      if (!wanted) return;
      const loaded = this.messages();
      if (loaded.some(m => m.id === wanted)) {
        this.channelSvc.requestedMessageId.set(null);
        // After render, or the element the scroll targets does not exist yet.
        queueMicrotask(() => this.scrollToMessage(wanted));
        return;
      }
      // Not loaded yet: pull the next older page. Bounded by hasMore, so a message in another
      // channel (or a deleted one) stops at the end of the history instead of looping.
      if (this.hasMore() && !this.loading()) this.loadMore();
      else if (!this.hasMore()) this.channelSvc.requestedMessageId.set(null);
    }, { injector: this.injector });

    // The calendar's Join button asked to open this channel's call. It waits for the channel
    // itself, because the pre-join screen needs the title and the call needs the channel id.
    effect(() => {
      const wanted = this.channelSvc.requestedCallChannelId();
      if (!wanted) return;

      const ch = this.channel();
      if (!ch || ch.id !== wanted) return;

      // Cleared first: startCall() opens a dialog, and leaving the request set would reopen it.
      this.channelSvc.requestedCallChannelId.set(null);
      this.startCall();
    }, { injector: this.injector });
  }

  /** Sends the newest message's time as the read point, if anything changed and the user can read it. */
  private markRead(): void {
    const channelId = this.channelId;
    // Pending/failed rows carry a browser clock time and no server identity — never a read point.
    const newest    = this.messages().filter(m => !m.sendState).at(-1);
    if (!channelId || !newest || !this.canPost() || this.document.visibilityState !== 'visible') return;
    if (this.lastSentRead[channelId] === newest.createdAt) return;
    this.lastSentRead[channelId] = newest.createdAt;
    this.channelSvc.markRead(channelId, newest.createdAt).subscribe({
      error: () => { delete this.lastSentRead[channelId]; }, // allow a retry on the next trigger
    });
  }

  /** Fetches display names for author ids not yet cached. @param msgs Messages to resolve. */
  private resolveAuthors(msgs: MessageDto[]): void {
    const known   = this.authors();
    // Mentioned users too, so their @name can be highlighted in the body.
    const ids     = msgs.flatMap(m => [m.authorId, ...(m.mentions ?? [])]);
    const missing = [...new Set(ids)].filter(id => !known[id]);
    if (!missing.length) return;

    // Pull these authors' custom statuses (CF-19) so the emoji shows beside their name.
    this.presence.fetchCustomStatuses(missing).subscribe();

    // One request for the whole page's authors — a page with 15 distinct authors used to fire 15.
    this.directory.getUsers(missing).subscribe({
      next: users => this.authors.update(a => ({
        ...a,
        ...Object.fromEntries(users.map(u => [u.id, u])),
      })),
      error: () => { /* show short id */ },
    });
  }

  /**
   * Keeps the topbar call button in step with the channel's calls.
   *
   * The prompt itself is the shell's: it has to appear whatever the user is looking at. All
   * this does is light the button for someone already in the right conversation.
   */
  private subscribeCalls(): void {
    this.realtime.callStarted$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(e => {
        if (e.byUserId === this.currentUserId()) return;
        if (this.calls.inCall()) return;
        this.ringingChannelId.set(e.channelId);
      });

    this.realtime.callEnded$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(e => {
        if (this.ringingChannelId() === e.channelId) this.ringingChannelId.set(null);
      });
  }

  private subscribeRealtime(): void {
    this.realtime.reconnected$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => void this.catchUp());

    this.realtime.messageReceived$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(e => {
        if (e.channelId !== this.channelId) return;
        const msg = messageFromRealtime(e);
        // The timeline shows top-level messages only (as the list API does) — a thread reply here would
        // appear now and vanish on reload.
        if (msg.parentId) return;
        // 'keep': never overwrite a copy already in the list — the sender's POST response or a catch-up
        // fetch may carry reactions added since, and old events still deliver only a preview stub.
        this.messages.update(prev => mergeMessages(prev, [msg], 'keep'));
        this.resolveAuthors([msg]);
      });

    this.realtime.messageEdited$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(e => {
        if (e.channelId !== this.channelId) return;
        this.messages.update(prev =>
          prev.map(m => m.id === e.messageId ? { ...m, body: e.newBody, editedAt: e.editedAt } : m)
        );
      });

    this.realtime.messageDeleted$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(e => {
        if (e.channelId !== this.channelId) return;
        // Tombstone in place (keep the slot + thread) rather than removing the row.
        this.messages.update(prev => prev.map(m =>
          m.id === e.messageId
            ? { ...m, isDeleted: true, body: '', reactions: [], attachments: [], editedAt: null }
            : m));
      });

    this.realtime.reactionAdded$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(e => {
        if (e.channelId !== this.channelId) return;
        this.messages.update(prev => prev.map(m => applyReaction(m, e.messageId, e.userId, e.emoji)));
      });

    this.realtime.reactionRemoved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(e => {
        if (e.channelId !== this.channelId) return;
        this.messages.update(prev => prev.map(m => removeReaction(m, e.messageId, e.userId, e.emoji)));
      });

    // CF-15: the other DM participant read up to a point — advance the "Seen" marker (never backwards).
    this.realtime.readReceipt$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(e => {
        if (e.channelId !== this.channelId || e.userId === this.currentUserId()) return;
        this.otherReadAtMs.update(cur => Math.max(cur, Date.parse(e.readAt)));
      });

    this.realtime.messagePinChanged$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(e => {
        if (e.channelId !== this.channelId) return;
        this.messages.update(prev => prev.map(m => m.id === e.messageId ? { ...m, isPinned: e.isPinned } : m));
        this.applyPinToBar(e.messageId, e.isPinned);
      });

    this.realtime.channelAccessRevoked$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(e => {
        if (e.channelId !== this.channelId) return;
        const ch = this.channel();
        // A public channel stays readable to non-members — swap the composer for the join bar. But NOT when
        // this revoke is a public→private lock-down (nowPrivate): the channel is no longer visible at all.
        if (ch && !ch.isPrivate && !e.nowPrivate) {
          this.channel.update(c => (c ? { ...c, isMember: false, memberCount: Math.max(0, c.memberCount - 1) } : c));
          return;
        }
        // Private (or just locked down): the server already stopped the stream; close the view.
        this.infoOpen.set(false);
        this.channelSvc.selectChannel('');
      });
  }
}
