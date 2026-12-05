import {
  ChangeDetectionStrategy, Component, computed, effect, ElementRef, HostListener,
  inject, input, output, signal, untracked,
} from '@angular/core';
import { DatePipe, DOCUMENT, NgTemplateOutlet } from '@angular/common';
import { AttachmentDto, AttachmentKind, MessageDto, ReactionGroup, ReactionToggle } from '../../models/message.model';
import { MESSAGE_EDIT_WINDOW_MS } from '../../utils/message-edit.util';
import { DirectoryUser } from '../../models/directory.model';
import { MentionLabel, renderMarkdown } from '../../utils/markdown.util';
import { groupReactions } from '../../utils/reaction.util';
import { ConfirmDialogService } from '../../services/confirm-dialog.service';
import { ToastService } from '../../core/services/toast.service';
import { PresenceService } from '../../services/presence.service';
import { ConfigService } from '../../core/services/config.service';
import { AttachmentViewComponent } from '../attachment-view/attachment-view.component';
import { WorkItemUnfurlComponent } from '../work-item-unfurl/work-item-unfurl.component';
import { extractWorkItemKeys } from '../../utils/work-item-link.util';
import { UserAvatarComponent } from '../user-avatar/user-avatar.component';

interface MessageRow {
  msg: MessageDto;
  /** True when this is the first message in a consecutive same-author group (> 5 min gap). */
  showHeader: boolean;
  /** True when this message was sent by the current user. */
  isOwn: boolean;
  /** True when the next message is from the same author (suppress bottom radius). */
  isContinued: boolean;
  /** Day-separator label (e.g. "Today") shown above this row when the date changes; null otherwise. */
  dateLabel: string | null;
  /** True when someone else's message @mentions the current user — the bubble is tinted. */
  mentionsMe: boolean;
  /** Reactions grouped one chip per emoji, marking the ones the viewer added. */
  reactions: ReactionGroup[];
  /** True when the message is a deletion tombstone. */
  isDeleted: boolean;
  /** True when the viewer may edit it (author, within the window, not deleted). */
  canEdit: boolean;
  /** True when the viewer may delete it (author within window, or a moderator). */
  canDelete: boolean;
  /** The message this one quote-replies to (resolved from messagesById); null if none/unresolved. */
  quoted: MessageDto | null;
  /** True when this message was forwarded from elsewhere. */
  forwarded: boolean;
  /** True when the message is pinned. */
  isPinned: boolean;
  /** Message body rendered from Markdown to safe HTML. */
  html: string;
  /** DASHBOARD work-item keys linked in the body, to unfurl as preview cards; empty when none. */
  workItemKeys: string[];
  /** Delivery state of the viewer's own not-yet-acked message; null once the server has it. */
  sendState: 'sending' | 'queued' | 'failed' | null;
  /** True when this is the first message the viewer has not read — draws the "New" divider above it. */
  isFirstUnread: boolean;
}

/**
 * Renders a bubble-style chat list.
 * Own messages appear on the right (accent bubble); others on the left (surface bubble + avatar).
 * Consecutive messages from the same author within 5 minutes are visually grouped.
 */
/** How long a touch must be held to open the message menu. */
const LONG_PRESS_MS = 450;

/** How far a finger may drift during a long-press before it counts as a scroll. */
const PRESS_SLOP = 10;

/** How long the post-long-press click guard stays armed. */
const TAP_GUARD_MS = 300;

@Component({
  selector: 'app-message-list',
  standalone: true,
  imports: [DatePipe, NgTemplateOutlet, AttachmentViewComponent, WorkItemUnfurlComponent, UserAvatarComponent],
  templateUrl: './message-list.component.html',
  styleUrl: './message-list.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MessageListComponent {
  private readonly document = inject(DOCUMENT);
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly toast         = inject(ToastService);
  private readonly presence = inject(PresenceService);
  private readonly config   = inject(ConfigService);
  private readonly host     = inject(ElementRef<HTMLElement>);

  /** Whether the view is scrolled to (near) the bottom. Drives auto-follow + the scroll-down button. */
  protected readonly atBottom = signal(true);

  /** True while an older-messages page is loading (set when we trigger loadMore). */
  private loadingOlder = false;
  /** Scroll height + offset captured just before an older-page load, to anchor position after prepend. */
  private preLoadScrollHeight = 0;
  private preLoadScrollTop = 0;

  constructor() {
    effect(() => {
      this.messages(); // track list changes
      const el = this.host.nativeElement;
      if (this.loadingOlder) {
        // Older messages prepended — keep the previously-top message anchored (no jump).
        setTimeout(() => {
          el.scrollTop = el.scrollHeight - this.preLoadScrollHeight + this.preLoadScrollTop;
          this.loadingOlder = false;
        });
      } else if (untracked(() => this.atBottom())) {
        // New message appended while at bottom — follow it.
        setTimeout(() => this.scrollToBottom());
      }
    });
  }

  /**
   * Tracks bottom proximity (auto-follow + scroll-down button) and triggers infinite
   * scroll-up: when the user nears the top and more history exists, request an older page.
   */
  @HostListener('scroll')
  protected onScroll(): void {
    const el = this.host.nativeElement;
    this.atBottom.set(el.scrollHeight - el.scrollTop - el.clientHeight < 150);

    if (el.scrollTop < 120 && this.hasMore() && !this.loadingOlder) {
      this.loadingOlder = true;
      this.preLoadScrollHeight = el.scrollHeight;
      this.preLoadScrollTop = el.scrollTop;
      this.loadMore.emit();
    }
  }

  /**
   * Scrolls to the first unread message when there is one, otherwise to the newest — what the
   * "↓ N new" button does: it should land on where reading resumes, not past it.
   */
  protected jumpToNew(): void {
    const i = this.firstUnreadIndex();
    const id = i < 0 ? null : this.messages()[i]?.id;
    if (id) this.scrollToMessage(id);
    else this.scrollToBottom();
  }

  /** Scrolls the list to the newest message. */
  protected scrollToBottom(): void {
    const el = this.host.nativeElement;
    el.scrollTop = el.scrollHeight;
  }

  readonly messages      = input.required<MessageDto[]>();
  /** Map of authorId → resolved directory profile (name + avatar class). */
  readonly authors       = input<Record<string, DirectoryUser>>({});
  readonly hasMore       = input<boolean>(false);
  /** The current user's id — messages matching this id are shown on the right. */
  readonly currentUserId = input<string>('');
  /**
   * Id of the message to flash-highlight (set by the parent when a search result is clicked).
   * The corresponding bubble row receives the `bubble-row-highlight` class.
   */
  readonly highlightedId = input<string | null>(null);

  /**
   * DM "Seen" marker (CF-15): the other participant's read point in ms. The last of the viewer's own
   * messages at or before this time shows a "Seen" label. 0 disables it (non-DM, or never read).
   */
  readonly seenAtMs = input<number>(0);

  /**
   * The viewer's own read point in ms — the first message from someone else after it gets the "New"
   * divider, and anything after it counts toward the "N new" jump button. 0 disables both.
   */
  readonly lastReadAtMs = input<number>(0);

  /** Whether the viewer may react (channel members only — the API refuses non-members). */
  readonly canReact = input<boolean>(false);
  /** Whether the viewer may moderate (delete anyone's message) — Owner/Admin or ManageChannels. */
  readonly canModerate = input<boolean>(false);
  /** All messages keyed by id, so a quote-reply can show a preview of the quoted message. */
  readonly messagesById = input<Record<string, MessageDto>>({});

  /** Emits when older messages are requested. */
  readonly loadMore = output<void>();
  /** Emits when the viewer toggles a reaction (adds it, or removes it when they already have it). */
  readonly toggleReaction = output<ReactionToggle>();
  /** Emits the message id + new body when the viewer saves an edit. */
  readonly editMessage = output<{ messageId: string; body: string }>();
  /** Emits the message id when the viewer deletes a message. */
  readonly deleteMessage = output<string>();
  /** Emits the top-level message id when the viewer opens its thread. */
  readonly openThread = output<string>();
  /** Emits the message id when the viewer picks "Reply" (quote-reply). */
  readonly replyToMessage = output<string>();
  /** Emits the message id when the viewer picks "Forward". */
  readonly forwardMessage = output<string>();
  /** Emits { messageId, pin } when the viewer pins/unpins a message. */
  readonly togglePin = output<{ messageId: string; pin: boolean }>();
  /** Emits the pending row's id when the viewer retries a message that failed to send. */
  readonly retrySend = output<string>();
  /** Emits the pending row's id when the viewer discards a message that failed to send. */
  readonly discardSend = output<string>();

  /** Id of the message being edited inline; null when none. */
  protected readonly editingId = signal<string | null>(null);
  /** Working copy of the body while editing. */
  protected readonly editDraft = signal('');

  /** Emoji offered in the quick picker. */
  protected readonly quickEmojis = ['👍', '❤️', '😂', '🎉', '😮', '😢', '👀', '✅'] as const;
  /**
   * Toggles the viewer's reaction and closes the menu it was picked from.
   * @param messageId Message reacted to.
   * @param emoji Emoji clicked.
   */
  protected toggle(messageId: string, emoji: string): void {
    if (!this.canReact()) return;
    this.toggleReaction.emit({ messageId, emoji });
    this.menuFor.set(null);
  }

  /** Message id whose "more actions" (…) menu is open; null when closed. */
  protected readonly menuFor = signal<string | null>(null);

  /** Opens/closes the … menu for a message. @param messageId Message id. */
  protected toggleMenu(messageId: string): void {
    this.menuFor.update(id => (id === messageId ? null : messageId));
  }

  /**
   * R replies to, and E edits, the message whose menu is open — the shortcuts the menu advertises.
   * Only while a menu is open, so typing in the composer is never intercepted.
   * @param e The key event.
   */
  @HostListener('document:keydown', ['$event'])
  protected onMenuShortcut(e: KeyboardEvent): void {
    const id = this.menuFor();
    if (!id || e.ctrlKey || e.metaKey || e.altKey) return;
    const row = this.rows().find(r => r.msg.id === id);
    if (!row) return;

    const key = e.key.toLowerCase();
    if (key === 'r') { e.preventDefault(); this.pickReply(id); }
    else if (key === 't') { e.preventDefault(); this.pickThread(id); }
    else if (key === 'e' && row.canEdit) { e.preventDefault(); this.startEdit(row); }
    else if (e.key === 'Escape') { e.preventDefault(); this.menuFor.set(null); }
  }

  /**
   * Right-click anywhere on a message opens the same menu as the ⋯ button (spec page 15, note 2).
   * Ignored over a link or a selection, where the browser's own menu is what the user wants.
   * @param e The context-menu event.
   * @param messageId Message right-clicked.
   */
  protected onContextMenu(e: MouseEvent, messageId: string): void {
    const target = e.target as HTMLElement | null;
    if (target?.closest('a')) return;
    if (this.document.getSelection()?.toString()) return;
    e.preventDefault();
    this.menuFor.set(messageId);
  }

  /**
   * Opens the same menu on a tap, for devices with no hover (spec page 18).
   *
   * Without this the toolbar — and so react, reply, thread, edit, delete and pin — was
   * unreachable on a phone: `:hover` was the only thing that revealed it. `contextmenu` covers
   * Android long-press but iOS Safari never fires it on an ordinary element.
   *
   * @param e The tap.
   */
  protected onBubbleTap(e: Event): void {
    if (this.document.defaultView?.matchMedia('(hover: hover)').matches) return;
    const target = e.target as HTMLElement | null;
    // A tap on a link, a button or the toolbar itself means what it says.
    if (target?.closest('a, button')) return;
    if (this.document.getSelection()?.toString()) return;
    // A plain tap closes an open menu but never opens one — opening is long-press, so that a
    // tap on a message stays a tap.
    if (this.menuFor() === null) return;
    this.tapHandled = true;
    this.menuFor.set(null);
  }

  /** Set by {@link onBubbleTap} so the document-click handler lets that click through. */
  private tapHandled = false;

  /** Pending long-press timer, cleared if the finger moves or lifts first. */
  private pressTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Starts the long-press that opens the … menu on touch — the gesture a phone user expects,
   * where showing the toolbar on every message at once just made the thread look busy.
   * @param e The pointer-down.
   * @param messageId Message pressed.
   */
  protected onPressStart(e: PointerEvent, messageId: string): void {
    if (e.pointerType === 'mouse') return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('a, button')) return;

    this.clearPress();
    // Remember where the finger landed: a scroll starts as a press, so the press is only
    // cancelled once the finger has actually travelled, not on the first stray move event.
    this.pressOrigin = { x: e.clientX, y: e.clientY };
    this.pressTimer = setTimeout(() => {
      this.pressTimer = null;
      if (this.document.getSelection()?.toString()) return;
      // Consumed by the document-click handler, which otherwise sees the tap that ends this
      // press and closes the menu immediately. Cleared on a timer rather than by that click,
      // because a long-press does not always produce one — and a stuck flag then swallowed
      // the NEXT tap anywhere on the page, leaving the menu impossible to dismiss.
      this.tapHandled = true;
      setTimeout(() => { this.tapHandled = false; }, TAP_GUARD_MS);
      this.menuFor.set(messageId);
      // Confirms the press landed, on the devices that support it.
      this.document.defaultView?.navigator?.vibrate?.(10);
    }, LONG_PRESS_MS);
  }

  /** Cancels a pending long-press: a lift or a cancel is not a press. */
  protected clearPress(): void {
    if (this.pressTimer !== null) { clearTimeout(this.pressTimer); this.pressTimer = null; }
    this.pressOrigin = null;
  }

  /**
   * Cancels the press once the finger has moved far enough to be a scroll rather than a hold.
   * @param e The pointer-move.
   */
  protected onPressMove(e: PointerEvent): void {
    if (this.pressTimer === null || !this.pressOrigin) return;
    const dx = Math.abs(e.clientX - this.pressOrigin.x);
    const dy = Math.abs(e.clientY - this.pressOrigin.y);
    if (dx > PRESS_SLOP || dy > PRESS_SLOP) this.clearPress();
  }

  /** Where the finger landed, so {@link onPressMove} can measure how far it has travelled. */
  private pressOrigin: { x: number; y: number } | null = null;

  /**
   * Closes the open … menu when the user clicks outside the message toolbar.
   * Click-outside (not mouseleave) is deliberate: the menu sits a few px below the floating toolbar,
   * and closing on mouseleave made the gap between them impossible to cross — the menu vanished before
   * the cursor reached it.
   * @param target The clicked element.
   */
  /**
   * Closes the open … menu on Escape. Without this a keyboard user could open the menu (the
   * toolbar buttons are reachable by Tab) but had no way to dismiss it — clicking away is a
   * pointer-only route.
   */
  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (this.menuFor() !== null) this.menuFor.set(null);
  }

  @HostListener('document:click', ['$event.target'])
  protected onDocumentClick(target: EventTarget | null): void {
    // A tap that just opened the menu is the same click event reaching the document; consume
    // the flag and leave the menu alone, or it would open and close in one gesture.
    if (this.tapHandled) { this.tapHandled = false; return; }
    if (this.menuFor() === null) return;
    const el = target as HTMLElement | null;
    if (el?.closest('.msg-toolbar')) return; // click inside the toolbar/menu — leave it open
    this.menuFor.set(null);
  }

  /** Picks "Reply" from the menu. @param messageId Message to quote. */
  protected pickReply(messageId: string): void { this.menuFor.set(null); this.replyToMessage.emit(messageId); }

  /** Opens the thread panel for a message, starting one if it has no replies yet. @param messageId Root message. */
  protected pickThread(messageId: string): void { this.menuFor.set(null); this.openThread.emit(messageId); }

  /** Picks "Forward" from the menu. @param messageId Message to forward. */
  protected pickForward(messageId: string): void { this.menuFor.set(null); this.forwardMessage.emit(messageId); }

  /** Picks "Pin"/"Unpin" from the menu. @param row The row. */
  protected pickPin(row: MessageRow): void { this.menuFor.set(null); this.togglePin.emit({ messageId: row.msg.id, pin: !row.isPinned }); }

  /** A short preview of a quoted message for the inline quote box. @param m The quoted message. */
  protected quotedPreview(m: MessageDto): string {
    if (m.isDeleted) return 'Deleted message';
    return m.body.length > 80 ? m.body.slice(0, 80) + '…' : m.body;
  }

  /** Opens inline edit for a message, seeding the draft with its current body. @param row The row. */
  protected startEdit(row: MessageRow): void {
    this.menuFor.set(null);
    this.editingId.set(row.msg.id);
    this.editDraft.set(row.msg.body);
  }

  /** Cancels inline edit without saving. */
  protected cancelEdit(): void {
    this.editingId.set(null);
    this.editDraft.set('');
  }

  /** Emits the edit when the draft is non-empty and changed; closes edit mode. @param row The row. */
  protected saveEdit(row: MessageRow): void {
    const body = this.editDraft().trim();
    if (body && body !== row.msg.body) this.editMessage.emit({ messageId: row.msg.id, body });
    this.cancelEdit();
  }

  /** Keeps the edit draft in sync with the textarea. @param e Input event. */
  protected onEditInput(e: Event): void {
    this.editDraft.set((e.target as HTMLTextAreaElement).value);
  }

  /** Enter saves, Shift+Enter is a newline, Escape cancels. @param e Key event. @param row The row. */
  protected onEditKeydown(e: KeyboardEvent, row: MessageRow): void {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.saveEdit(row); }
    else if (e.key === 'Escape') { e.preventDefault(); this.cancelEdit(); }
  }

  /** Confirms then emits a delete. @param messageId Message id. */
  protected async confirmDelete(messageId: string): Promise<void> {
    this.menuFor.set(null);

    // Touch gets the confirm dialog (spec page 18: Delete sits far from Cancel, out of thumb reach);
    // a pointer gets the undo toast instead, which is faster and still reversible.
    const needsDialog = this.document.defaultView?.matchMedia('(pointer: coarse)').matches ?? false;
    if (needsDialog) {
      const ok = await this.confirmDialog.confirm({
        title: 'Delete this message?',
        description: 'It will be removed for everyone in the channel. You have 5 seconds to undo.',
        confirmText: 'Delete',
        tone: 'danger',
      });
      if (ok) this.deleteMessage.emit(messageId);
      return;
    }

    // Hide it at once so the delete feels immediate, and only tell the server if the undo lapses.
    this.pendingDeletes.update(set => new Set(set).add(messageId));
    let undone = false;
    this.toast.show('Message deleted', 'Undo', () => {
      undone = true;
      this.pendingDeletes.update(set => { const next = new Set(set); next.delete(messageId); return next; });
    });
    setTimeout(() => {
      if (undone) return;
      this.pendingDeletes.update(set => { const next = new Set(set); next.delete(messageId); return next; });
      this.deleteMessage.emit(messageId);
    }, ToastService.DurationMs);
  }

  /** Ids hidden while their undo window is open — they are not deleted server-side yet. */
  private readonly pendingDeletes = signal<ReadonlySet<string>>(new Set());

  /** Tooltip listing who reacted, e.g. "Alice, Bob". @param g Reaction group. */
  protected reactorNames(g: ReactionGroup): string {
    return g.userIds.map(id => this.authors()[id]?.name ?? 'Someone').join(', ');
  }

  /**
   * Index of the first message the viewer has not read — where the "New" divider goes. -1 when the
   * channel is fully read, or when the unread run starts at the very first loaded message (a divider
   * pinned to the top of the history is noise, not a reading cue).
   */
  private readonly firstUnreadIndex = computed(() => {
    const at = this.lastReadAtMs();
    if (!at) return -1;
    const me = this.currentUserId();
    const i = this.messages().findIndex(
      m => m.authorId !== me && !m.sendState && Date.parse(m.createdAt) > at,
    );
    return i > 0 ? i : -1;
  });

  /** How many unread messages sit below the fold — the count on the "↓ N new" button. */
  protected readonly newCount = computed(() => {
    const i = this.firstUnreadIndex();
    return i < 0 ? 0 : this.messages().length - i;
  });

  /** Computed rows with grouping metadata. */
  readonly rows = computed<MessageRow[]>(() => {
    const hidden = this.pendingDeletes();
    const list = hidden.size ? this.messages().filter(m => !hidden.has(m.id)) : this.messages();
    const me   = this.currentUserId();
    const firstUnread = this.firstUnreadIndex();
    return list.map((msg, i) => {
      const prev = list[i - 1];
      const next = list[i + 1];
      const gap  = prev
        ? new Date(msg.createdAt).getTime() - new Date(prev.createdAt).getTime()
        : Infinity;
      const nextGap = next
        ? new Date(next.createdAt).getTime() - new Date(msg.createdAt).getTime()
        : Infinity;

      const showHeader  = !prev || prev.authorId !== msg.authorId || gap > 5 * 60_000;
      const isContinued = !!next && next.authorId === msg.authorId && nextGap <= 5 * 60_000;

      const sameDay   = prev && new Date(prev.createdAt).toDateString() === new Date(msg.createdAt).toDateString();
      const dateLabel = sameDay ? null : this.dayLabel(msg.createdAt);

      const isOwn      = msg.authorId === me;
      const mentionsMe = !isOwn && !!me && (msg.mentions ?? []).includes(me);
      const reactions  = groupReactions(msg.reactions, me);
      const isDeleted  = !!msg.isDeleted;
      // Mirror the server: author may edit/delete within 24h; a moderator may delete anything, anytime.
      const inWindow   = Date.now() - new Date(msg.createdAt).getTime() <= MESSAGE_EDIT_WINDOW_MS;
      // A not-yet-acked message has no server id: editing or deleting it would 404.
      const unsent     = !!msg.sendState;
      const canEdit    = !isDeleted && !unsent && isOwn && inWindow;
      const canDelete  = !isDeleted && !unsent && ((isOwn && inWindow) || this.canModerate());
      const html       = isDeleted ? '' : renderMarkdown(msg.body, this.mentionLabels(msg));
      const quoted     = msg.replyToId ? (this.messagesById()[msg.replyToId] ?? null) : null;
      const forwarded  = !!msg.forwardedFromId;
      const isPinned   = !!msg.isPinned;
      const workItemKeys = isDeleted ? [] : extractWorkItemKeys(msg.body, this.config.dashboardUrl);
      const sendState    = msg.sendState ?? null;
      const isFirstUnread = i === firstUnread;
      return { msg, showHeader, isOwn, isContinued, dateLabel, mentionsMe, reactions, isDeleted, canEdit, canDelete, quoted, forwarded, isPinned, html, workItemKeys, sendState, isFirstUnread };
    });
  });

  /**
   * Id of the viewer's own message under which to show "Seen" (CF-15): their most recent non-deleted
   * message at or before the other participant's read point. Empty when there is nothing seen yet.
   */
  readonly seenMessageId = computed(() => {
    const at = this.seenAtMs();
    if (!at) return '';
    const me = this.currentUserId();
    let seenId = '';
    for (const m of this.messages()) {
      if (m.authorId === me && !m.isDeleted && new Date(m.createdAt).getTime() <= at) seenId = m.id;
    }
    return seenId;
  });

  /** Human day label for a date separator: "Today", "Yesterday", or a formatted date. */
  private dayLabel(iso: string): string {
    const d     = new Date(iso);
    const today = new Date();
    const yest  = new Date(); yest.setDate(today.getDate() - 1);
    if (d.toDateString() === today.toDateString()) return 'Today';
    if (d.toDateString() === yest.toDateString())  return 'Yesterday';
    return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  }

  /**
   * Names to highlight as @mentions in a message — only users the message really mentions, and only once
   * their names are resolved (the page resolves mentioned ids alongside authors).
   * @param msg The message.
   * @returns Labels for renderMarkdown.
   */
  private mentionLabels(msg: MessageDto): MentionLabel[] {
    const me = this.currentUserId();
    const users = this.authors();
    return (msg.mentions ?? [])
      .map(id => ({ name: users[id]?.name ?? '', self: id === me }))
      .filter(m => m.name);
  }

  /** Display name for an author id. @param authorId Author id. */
  authorName(authorId: string): string {
    return this.authors()[authorId]?.name ?? `User ${authorId.slice(0, 8)}`;
  }

  /** Avatar letter for an author (first character of their name). @param authorId Author id. */
  authorInitial(authorId: string): string {
    return (this.authors()[authorId]?.name ?? '?').charAt(0).toUpperCase();
  }

  /** The author's uploaded picture, or null to fall back to their colour. @param authorId Author id. */
  authorAvatarUrl(authorId: string): string | null {
    return this.authors()[authorId]?.avatarUrl ?? null;
  }

  /** The author's avatar colour class. @param authorId Author id. */
  authorAvatarClass(authorId: string): string {
    return this.authors()[authorId]?.avatarClass ?? 'avatar-neutral';
  }

  /** The author's custom-status emoji to show beside their name, or '' when none (CF-19). */
  authorStatusEmoji(authorId: string): string {
    return this.presence.getCustomStatus(authorId)?.emoji ?? '';
  }

  /** The author's custom-status note, for a tooltip on the emoji (CF-19). */
  authorStatusText(authorId: string): string {
    return this.presence.getCustomStatus(authorId)?.text ?? '';
  }

  /**
   * Smoothly scrolls the message list to the bubble with the given message id.
   * Called by the parent component when the user clicks a search result.
   * @param id Message id to scroll to.
   */
  scrollToMessage(id: string): void {
    this.document
      .getElementById('msg-' + id)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  /**
   * The image attachments of one message, so the viewer can page between them.
   * @param msg The message.
   * @returns Its images in order; empty when it has none.
   */
  protected imagesOf(msg: MessageDto): AttachmentDto[] {
    return msg.attachments?.filter(a => a.kind === AttachmentKind.Image) ?? [];
  }
}
