import {
  AfterViewInit, ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef,
  HostListener, inject, input, OnInit, output, signal, viewChild,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ChannelService } from '../../services/channel.service';
import { MessageService } from '../../services/message.service';
import { ConfirmDialogService } from '../../services/confirm-dialog.service';
import { ChannelDto, ChannelMemberRole, ChannelNotificationLevel, ChannelType } from '../../models/channel.model';
import { ChannelMembersPanelComponent } from '../channel-members-panel/channel-members-panel.component';
import { ChannelFilesPanelComponent } from '../channel-files-panel/channel-files-panel.component';
import { ChannelNotificationsSheetComponent } from '../channel-notifications-sheet/channel-notifications-sheet.component';
import { DirectoryUser } from '../../models/directory.model';
import { DirectoryService } from '../../services/directory.service';
import { MessageDto } from '../../models/message.model';
import { extractSharedLinks } from '../../utils/link-extract.util';
import { isGeneratedGroupName } from '../../utils/group-name.util';

type InfoTab = 'about' | 'members' | 'files' | 'pinned' | 'settings';

/**
 * Channel Details — one panel holding everything about a channel (screen spec page 3, note 1):
 * Members, Files & media, Pinned and About, plus Settings for an owner.
 *
 * Files and Pinned used to be separate panels opened from their own topbar buttons, which meant
 * three different ways to reach channel information. They are tabs here instead, so the topbar
 * keeps only Search.
 */
@Component({
  selector: 'app-channel-info-panel',
  standalone: true,
  imports: [DatePipe, ChannelMembersPanelComponent, ChannelFilesPanelComponent, ChannelNotificationsSheetComponent],
  templateUrl: './channel-info-panel.component.html',
  styleUrl: './channel-info-panel.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChannelInfoPanelComponent implements OnInit, AfterViewInit {
  private readonly channelSvc = inject(ChannelService);
  private readonly messageSvc = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly directory = inject(DirectoryService);
  private readonly confirmDialog = inject(ConfirmDialogService);

  readonly channel       = input.required<ChannelDto>();
  /** Author id → profile, for "shared by" names in the Files tab (supplied by the page). */
  readonly authors       = input<Record<string, DirectoryUser>>({});
  /** The channel's loaded messages, which the Links tab reads URLs out of. */
  readonly messages      = input<MessageDto[]>([]);
  readonly channelId     = input.required<string>();
  readonly currentUserId = input.required<string>();
  readonly initialTab    = input<InfoTab>('about');
  /**
   * What to call this channel in the header. A DM's stored `name` is the internal
   * `dm-{id}-{id}` slug, which the page has already resolved to the other person's name.
   */
  readonly displayName   = input<string>('');

  /** The header title: the resolved name when the caller supplies one, else the stored name. */
  protected readonly headerName = computed(() => this.displayName() || this.channel().name);

  readonly closed             = output<void>();
  readonly memberCountChanged = output<number>();
  /** Emitted after the topic is updated so the parent can refresh its channel copy. */
  readonly topicChanged = output<string>();
  /** The group was renamed, so the channel list and header can show the new name. */
  readonly renamed = output<string>();
  /** Emitted after leaving the channel. */
  readonly left = output<void>();
  /** Emitted after joining the channel. */
  readonly joined = output<void>();
  /** Emitted after the channel visibility changes (true = now private). */
  readonly visibilityChanged = output<boolean>();
  /** Emitted after ownership is transferred (payload = new owner's user id). */
  readonly ownershipTransferred = output<string>();
  /** Emitted after archive/reopen so the parent can refresh its channel copy. */
  readonly archivedChanged = output<boolean>();
  /** Emitted with a message id when the viewer picks a file, link or pin — the page scrolls to it. */
  readonly jumpTo = output<string>();
  /** Emitted with { messageId, pin } when the viewer unpins from the Pinned tab. */
  readonly togglePin = output<{ messageId: string; pin: boolean }>();

  /** True while a visibility change is in flight. */
  protected readonly changingVisibility = signal(false);
  protected readonly archiving = signal(false);

  /** True when the channel is currently private (drives the Settings toggle). */
  protected get isPrivate(): boolean {
    return this.channel().isPrivate;
  }

  readonly ChannelType = ChannelType;

  protected readonly tab          = signal<InfoTab>('about');
  protected readonly editingTopic = signal(false);
  protected readonly topicDraft   = signal('');
  protected readonly savingTopic  = signal(false);

  protected readonly editingName = signal(false);
  protected readonly nameDraft   = signal('');
  protected readonly savingName  = signal(false);
  protected readonly copied       = signal(false);

  // ── Per-channel notification override (spec page 18) ──────────────────────
  /** Whether the notification sheet is open. */
  protected readonly notifSheetOpen = signal(false);
  /** The viewer's level for this channel; Default follows their global setting. */
  protected readonly myNotificationLevel = signal(ChannelNotificationLevel.Default);
  /** Whether the viewer has muted this channel. */
  protected readonly myMuted = signal(false);

  /** The current level as a word, for the row in About. */
  protected notificationLevelLabel(): string {
    if (this.myMuted()) return 'Muted';
    switch (this.myNotificationLevel()) {
      case ChannelNotificationLevel.AllMessages:    return 'All new messages';
      case ChannelNotificationLevel.MentionsAndDms: return 'Mentions & DMs';
      case ChannelNotificationLevel.MentionsOnly:   return 'Mentions only';
      case ChannelNotificationLevel.Nothing:        return 'Nothing';
      default:                                      return 'Use default';
    }
  }

  /**
   * Keeps the row in step after the sheet saves.
   * @param e The level and mute flag that were saved.
   */
  protected onNotificationsSaved(e: { level: ChannelNotificationLevel; muted: boolean }): void {
    this.myNotificationLevel.set(e.level);
    this.myMuted.set(e.muted);
  }

  /** Pinned messages in this channel, loaded when the Pinned tab is first opened. */
  protected readonly pinned = signal<MessageDto[]>([]);
  protected readonly pinnedLoading = signal(false);
  private pinnedLoaded = false;

  /** Display name of whoever created the channel; null until resolved, or when unknown. */
  protected readonly creatorName = signal<string | null>(null);

  ngOnInit(): void {
    this.tab.set(this.initialTab());
    if (this.initialTab() === 'pinned') this.loadPinned();

    // "Created July 9, 2026" says when but not by whom. The id comes from the channel; the name
    // lives in Directory, which memoises so reopening the panel costs no request.
    this.directory.getUserOrNull(this.channel().createdBy ?? null)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: u => this.creatorName.set(u?.name ?? null),
        // A missing name is not worth an error state; the date alone still reads fine.
        error: () => this.creatorName.set(null),
      });

    // The About row has to say the real level, not "Use default" for everyone.
    this.channelSvc.listMembers(this.channelId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: members => {
          const me = members.find(m => m.userId === this.currentUserId());
          if (!me) return;
          this.myNotificationLevel.set(me.notificationLevel ?? ChannelNotificationLevel.Default);
          this.myMuted.set(me.muted);
        },
        error: () => { /* the row falls back to "Use default", which is the server default anyway */ },
      });
  }

  /**
   * Switches tab, loading the pinned list the first time it is needed.
   * @param t The tab to show.
   */
  protected selectTab(t: InfoTab): void {
    this.tab.set(t);
    if (t === 'pinned') this.loadPinned();
  }

  // ── Tab strip scrolling ──────────────────────────────────────────────────
  /** The scrollable tab strip. */
  private readonly tabStrip = viewChild<ElementRef<HTMLElement>>('tabStrip');

  /** True when the tabs do not all fit, so the arrows are worth showing. */
  protected readonly tabsOverflow = signal(false);
  /** True when the strip is scrolled fully left. */
  protected readonly tabsAtStart = signal(true);
  /** True when the strip is scrolled fully right. */
  protected readonly tabsAtEnd = signal(false);

  /**
   * Scrolls the tab strip by roughly two tabs.
   * @param direction -1 for left, 1 for right.
   */
  protected scrollTabs(direction: -1 | 1): void {
    const el = this.tabStrip()?.nativeElement;
    if (!el) return;
    el.scrollBy({ left: direction * Math.max(120, el.clientWidth * 0.6), behavior: 'smooth' });
  }

  /** Recomputes which arrows apply after the strip scrolls or resizes. */
  protected onTabScroll(): void {
    const el = this.tabStrip()?.nativeElement;
    if (!el) return;
    // 1px of slack: fractional layout widths otherwise leave an arrow enabled at the end.
    const max = el.scrollWidth - el.clientWidth;
    this.tabsOverflow.set(max > 1);
    this.tabsAtStart.set(el.scrollLeft <= 1);
    this.tabsAtEnd.set(el.scrollLeft >= max - 1);
  }

  ngAfterViewInit(): void {
    this.onTabScroll();
    // The panel can be resized with the window; the arrows follow.
    const ro = new ResizeObserver(() => this.onTabScroll());
    const el = this.tabStrip()?.nativeElement;
    if (el) ro.observe(el);
    this.destroyRef.onDestroy(() => ro.disconnect());
  }

  /** Fetches the channel's pinned messages once per open. */
  private loadPinned(): void {
    if (this.pinnedLoaded) return;
    this.pinnedLoaded = true;
    this.pinnedLoading.set(true);
    this.messageSvc.listPinned(this.channelId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: items => { this.pinned.set(items); this.pinnedLoading.set(false); },
        error: () => this.pinnedLoading.set(false),
      });
  }

  /**
   * Unpins a message from the Pinned tab and drops its row.
   * @param messageId Message to unpin.
   */
  protected unpin(messageId: string): void {
    this.pinned.update(list => list.filter(m => m.id !== messageId));
    this.togglePin.emit({ messageId, pin: false });
  }

  /** Jumps to a message and closes the panel, so the timeline is actually visible. */
  protected goTo(messageId: string): void {
    this.jumpTo.emit(messageId);
    this.closed.emit();
  }

  /** Links shared in this channel, newest first (read from the loaded messages). */
  protected readonly links = computed(() => extractSharedLinks(this.messages()));

  /** Display name for an author id. @param id Author id. @returns Their name, or a short fallback. */
  protected authorName(id: string): string {
    return this.authors()[id]?.name ?? `User ${id.slice(0, 8)}`;
  }

  /** A short preview of a message body for a pinned row. @param m The message. */
  protected preview(m: MessageDto): string {
    if (m.isDeleted) return 'Deleted message';
    return m.body.length > 90 ? m.body.slice(0, 90) + '…' : m.body;
  }

  /** True for DM/GroupDm channels — hides topic editing + leave. */
  protected get isDm(): boolean {
    return this.channel().type === ChannelType.Dm || this.channel().type === ChannelType.GroupDm;
  }

  /** True only for a group DM, which is the one conversation a person can name themselves. */
  protected get isGroupDm(): boolean {
    return this.channel().type === ChannelType.GroupDm;
  }

  /** True once somebody has named this group, rather than it still carrying the placeholder. */
  protected hasCustomName(): boolean {
    return !isGeneratedGroupName(this.channel().name);
  }

  /**
   * True when this user may rename the group. Mirrors what UpdateChannel enforces server-side
   * (Owner or Admin), so the Edit button is absent rather than failing with a 403 when pressed.
   */
  protected get canRename(): boolean {
    const r = this.channel().myRole;
    return r === ChannelMemberRole.Owner || r === ChannelMemberRole.Admin;
  }

  /** True when the current user is a member — drives the Leave/Join toggle. */
  protected get isMember(): boolean {
    return this.channel().isMember;
  }

  /** True when the current user owns the channel — owners can't leave (must transfer first). */
  protected get isOwner(): boolean {
    return this.channel().myRole === ChannelMemberRole.Owner;
  }

  /** True when the current user may archive/reopen the channel (Owner or Admin). */
  protected get canArchive(): boolean {
    const r = this.channel().myRole;
    return r === ChannelMemberRole.Owner || r === ChannelMemberRole.Admin;
  }

  /** Archives (or reopens) the channel after confirming. */
  protected async toggleArchive(): Promise<void> {
    if (this.archiving()) return;
    const archived = this.channel().isArchived;
    if (!archived) {
      const ok = await this.confirmDialog.confirm({
        title: 'Archive channel?',
        description: 'The channel becomes read-only — no new messages. You can reopen it later.',
        confirmText: 'Archive',
        tone: 'warning',
      });
      if (!ok) return;
    }
    this.archiving.set(true);
    const call = archived ? this.channelSvc.unarchive(this.channelId()) : this.channelSvc.archive(this.channelId());
    call.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.archiving.set(false); this.archivedChanged.emit(!archived); },
      error: () => this.archiving.set(false),
    });
  }

  protected startEditTopic(): void {
    this.topicDraft.set(this.channel().topic ?? '');
    this.editingTopic.set(true);
  }

  protected onTopicInput(event: Event): void {
    this.topicDraft.set((event.target as HTMLInputElement).value);
  }

  /** Opens the group-name editor, starting from the current name rather than the placeholder. */
  protected startEditName(): void {
    this.nameDraft.set(this.hasCustomName() ? this.channel().name : '');
    this.editingName.set(true);
  }

  protected onNameInput(event: Event): void {
    this.nameDraft.set((event.target as HTMLInputElement).value);
  }

  /**
   * Renames the group.
   *
   * An empty name is not a rename: the server keeps the current value for a blank one, so
   * sending it would close the editor while changing nothing.
   */
  protected saveName(): void {
    const name = this.nameDraft().trim();
    if (!name) return;

    this.savingName.set(true);
    this.channelSvc.update(this.channelId(), { name })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: updated => {
          this.savingName.set(false);
          this.editingName.set(false);
          this.renamed.emit(updated.name);
        },
        error: () => this.savingName.set(false),
      });
  }

  protected saveTopic(): void {
    const topic = this.topicDraft().trim();
    this.savingTopic.set(true);
    this.channelSvc.update(this.channelId(), { topic })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.savingTopic.set(false);
          this.editingTopic.set(false);
          this.topicChanged.emit(topic);
        },
        error: () => this.savingTopic.set(false),
      });
  }

  protected copyId(): void {
    try {
      navigator.clipboard?.writeText(this.channelId());
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 1500);
    } catch { /* clipboard unavailable */ }
  }

  protected leaveChannel(): void {
    this.channelSvc.leave(this.channelId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: () => this.left.emit(), error: () => { /* ignore */ } });
  }

  /** Switches the channel between Public and Private (owner only) and notifies the parent. */
  protected setVisibility(isPrivate: boolean): void {
    if (this.changingVisibility() || this.isPrivate === isPrivate) return;
    this.changingVisibility.set(true);
    this.channelSvc.changeVisibility(this.channelId(), isPrivate)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => { this.visibilityChanged.emit(isPrivate); this.changingVisibility.set(false); },
        error: () => this.changingVisibility.set(false),
      });
  }

  /** Joins the (public) channel, then notifies the parent to swap the composer in. */
  protected joinChannel(): void {
    this.channelSvc.join(this.channelId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: () => this.joined.emit(), error: () => { /* ignore */ } });
  }

  /** Escape closes the dialog, matching ConfirmDialogComponent. */
  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.closed.emit();
  }

}
