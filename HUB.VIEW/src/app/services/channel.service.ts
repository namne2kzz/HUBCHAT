import { inject, Injectable, signal } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { StorageKeys } from '../core/constants/storage-keys.constant';
import { ConfigService } from '../core/services/config.service';
import {
  AddChannelMemberRequest, ChannelDto, ChannelMemberDto,
  CreateChannelRequest, OpenLinkedThreadRequest, SetChannelNotificationsRequest, UpdateChannelRequest,
} from '../models/channel.model';

@Injectable({ providedIn: 'root' })
export class ChannelService {
  private readonly http   = inject(HttpClient);
  private readonly config = inject(ConfigService);
  private get apiUrl() { return `${this.config.apiBaseUrl}/channels`; }

  // ── Shared cache ─────────────────────────────────────────────────────────
  // Shell populates this after loading. Channel-detail-page reads it to
  // resolve slugs → channel objects without an extra network call.

  private readonly _channelsCache = signal<ChannelDto[] | null>(null);

  /** Null until the first workspace load completes; then the full channel list. */
  readonly channelsCache = this._channelsCache.asReadonly();

  // ── Selected channel (kept in state, not the URL — URL stays /{org}/channels) ──
  private static readonly SELECTION_KEY = 'hub.selectedChannel';
  private readonly _selectedId = signal<string | null>(this.readStoredSelection());

  /** The currently open channel id. Persisted so a refresh reopens it. */
  readonly selectedId = this._selectedId.asReadonly();

  /** Selects (opens) a channel by id and persists the choice. @param id Channel id. */
  selectChannel(id: string): void {
    this._selectedId.set(id);
    try { localStorage.setItem(ChannelService.SELECTION_KEY, id); } catch { /* storage unavailable */ }
    this.rememberVisit(id);
  }

  /**
   * Unread count per channel id. Owned here rather than in the shell because the welcome screen
   * needs the same numbers the sidebar badges show, and neither is the other's parent.
   */
  readonly unreadMap = signal<Record<string, number>>({});

  /** How many recently-visited channels the welcome screen offers. */
  private static readonly RecentLimit = 5;

  /** Recently opened channel ids, newest first. */
  readonly recentChannelIds = signal<string[]>(this.readRecent());

  /** Moves a channel to the front of the recent list and trims it. @param id Channel id. */
  private rememberVisit(id: string): void {
    const next = [id, ...this.recentChannelIds().filter(x => x !== id)]
      .slice(0, ChannelService.RecentLimit);
    this.recentChannelIds.set(next);
    try { localStorage.setItem(StorageKeys.recentChannels, JSON.stringify(next)); } catch { /* storage unavailable */ }
  }

  private readRecent(): string[] {
    try {
      const raw = localStorage.getItem(StorageKeys.recentChannels);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      // Anything could be in storage — only take it if it is really a list of strings.
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  }

  // ── Mobile: which of the two panes is on screen ───────────────────────────
  private readonly _mobilePane = signal<'list' | 'chat'>('list');

  /**
   * Which pane the phone layout shows. Lives here rather than in the shell because the shell
   * (channel list) and the channel page (its Back button) both drive it, and neither is the
   * other's parent. Ignored above the phone breakpoint, where both panes are visible.
   */
  readonly mobilePane = this._mobilePane.asReadonly();

  /**
   * Bumped when something outside the shell asks it to open a dialog — the welcome screen's
   * "New message" and "Create channel" buttons live in the channel page, which is not the
   * shell's child, so there is no @Output path from one to the other.
   */
  readonly newMessageRequest = signal(0);
  readonly createChannelRequest = signal(0);

  /** Asks the shell to open the new-direct-message dialog. */
  requestNewMessage(): void { this.newMessageRequest.update(n => n + 1); }

  /** Asks the shell to open the create-channel dialog. */
  requestCreateChannel(): void { this.createChannelRequest.update(n => n + 1); }

  /**
   * Id of a message the conversation should scroll to and highlight once it has loaded. Set by a
   * global search result, which lives in the sidebar and so has no @Output path to the channel page.
   * The page clears it after jumping, so re-opening the same channel does not jump again.
   */
  readonly requestedMessageId = signal<string | null>(null);

  /**
   * Opens a channel and asks it to jump to one message.
   * @param channelId Channel the message is in.
   * @param messageId Message to scroll to and highlight.
   */
  requestOpenMessage(channelId: string, messageId: string): void {
    this.requestedMessageId.set(messageId);
    this.selectChannel(channelId);
    this.showChatPane();
  }

  /**
   * Set when a channel should open its call pre-join screen as soon as it has loaded. The
   * calendar sets it from a meeting's Join button, which has no @Output path to the channel
   * page. The page clears it after acting, so re-opening the channel does not ring again.
   */
  readonly requestedCallChannelId = signal<string | null>(null);

  /**
   * Opens a channel and asks it to start or join its call.
   * @param channelId Channel whose call to open.
   */
  requestCall(channelId: string): void {
    this.requestedCallChannelId.set(channelId);
    this.selectChannel(channelId);
    this.showChatPane();
  }

  /** Shows the conversation pane on a phone. */
  showChatPane(): void { this._mobilePane.set('chat'); }

  /** Returns to the channel-list pane on a phone. */
  showListPane(): void { this._mobilePane.set('list'); }

  private readStoredSelection(): string | null {
    try { return localStorage.getItem(ChannelService.SELECTION_KEY); } catch { return null; }
  }

  /**
   * Sets the caller's notification preferences for one channel
   * (PUT /channels/{id}/notifications).
   * @param id Channel id.
   * @param body Level, mute flag and optional duration.
   * @returns Completes on success.
   */
  setNotifications(id: string, body: SetChannelNotificationsRequest): Observable<void> {
    return this.http.put<void>(`${this.apiUrl}/${id}/notifications`, body);
  }

  /** Stores the loaded channel list — called by shell after each successful list(). */
  updateCache(channels: ChannelDto[]): void { this._channelsCache.set(channels); }

  /**
   * Finds a channel by its slug in the local cache.
   * @param slug URL-safe channel slug (spaces → hyphens).
   * @returns The channel, or undefined if not found or cache not yet populated.
   */
  findBySlug(slug: string): ChannelDto | undefined {
    return this._channelsCache()?.find(c => c.slug === slug);
  }

  /**
   * Finds a channel by its id in the local cache.
   * @param id Channel id (UUID).
   * @returns The channel, or undefined if not found or cache not yet populated.
   */
  findById(id: string): ChannelDto | undefined {
    return this._channelsCache()?.find(c => c.id === id);
  }

  /**
   * Lists channels in a workspace visible to the caller.
   * @param workspaceId Workspace (DASHBOARD repository) id.
   * @returns Observable of channels.
   */
  /**
   * Marks the channel read up to a point (POST /channels/{id}/read). The server never moves the read
   * point backwards and caps it at "now", so calling this on every new message is safe.
   * @param id Channel id.
   * @param readAt Read up to this time — use the newest message's createdAt (server clock), not the browser's.
   * @returns Completes on success.
   */
  markRead(id: string, readAt: string): Observable<void> {
    return this.http.post<void>(`${this.apiUrl}/${id}/read`, { readAt });
  }

  list(workspaceId: string): Observable<ChannelDto[]> {
    const params = new HttpParams().set('workspaceId', workspaceId);
    return this.http.get<ChannelDto[]>(this.apiUrl, { params });
  }

  /** Gets a single channel by id. @param id Channel id. */
  get(id: string): Observable<ChannelDto> {
    return this.http.get<ChannelDto>(`${this.apiUrl}/${id}`);
  }

  /** Creates a new channel; caller becomes owner. @param request Channel payload. */
  create(request: CreateChannelRequest): Observable<ChannelDto> {
    return this.http.post<ChannelDto>(this.apiUrl, request);
  }

  /** Updates a channel's name and/or topic (admin/owner only). @param id Channel id. @param request Fields to update. */
  update(id: string, request: UpdateChannelRequest): Observable<ChannelDto> {
    return this.http.patch<ChannelDto>(`${this.apiUrl}/${id}`, request);
  }

  /** Switches a channel between Public and Private (owner only). @param id Channel id. @param isPrivate Target visibility. */
  changeVisibility(id: string, isPrivate: boolean): Observable<ChannelDto> {
    return this.http.patch<ChannelDto>(`${this.apiUrl}/${id}/visibility`, { isPrivate });
  }

  /** Transfers channel ownership to another member (owner only). @param id Channel id. @param newOwnerUserId New owner. */
  transferOwnership(id: string, newOwnerUserId: string): Observable<ChannelDto> {
    return this.http.put<ChannelDto>(`${this.apiUrl}/${id}/owner`, { newOwnerUserId });
  }

  /** Find-or-creates a channel linked to a DASHBOARD resource (POST /channels/linked). @param request Link payload. */
  openLinkedThread(request: OpenLinkedThreadRequest): Observable<ChannelDto> {
    return this.http.post<ChannelDto>(`${this.apiUrl}/linked`, request);
  }

  /** Adds the caller to a public channel (POST /channels/{id}/members). @param id Channel id. */
  join(id: string): Observable<void> {
    return this.http.post<void>(`${this.apiUrl}/${id}/members`, {});
  }

  /** Removes the caller from a channel (DELETE /channels/{id}/members/me). @param id Channel id. */
  /** Archives a channel (Owner/Admin). @param id Channel id. @returns Completes on success. */
  archive(id: string): Observable<void> {
    return this.http.post<void>(`${this.apiUrl}/${id}/archive`, {});
  }

  /** Reopens an archived channel (Owner/Admin). @param id Channel id. @returns Completes on success. */
  unarchive(id: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${id}/archive`);
  }

  leave(id: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${id}/members/me`);
  }

  /** Lists members of a channel. @param id Channel id. @returns Observable of member DTOs. */
  listMembers(id: string): Observable<ChannelMemberDto[]> {
    return this.http.get<ChannelMemberDto[]>(`${this.apiUrl}/${id}/members`);
  }

  /**
   * Adds another user to a channel (admin/owner only). Idempotent — safe if already a member.
   * Uses PUT /channels/{id}/members/{userId} to avoid collision with the self-join POST endpoint.
   * @param id      Channel id.
   * @param request Contains the user id to add.
   */
  addMember(id: string, request: AddChannelMemberRequest): Observable<ChannelMemberDto> {
    return this.http.put<ChannelMemberDto>(`${this.apiUrl}/${id}/members/${request.userId}`, {});
  }

  /**
   * Removes a member from a channel (admin/owner or ManageChannels permission only).
   * Idempotent — safe if the user is not a member.
   * @param channelId Channel id.
   * @param userId    User to remove.
   */
  removeMember(channelId: string, userId: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${channelId}/members/${userId}`);
  }

  /**
   * Opens (find-or-create) the canonical direct-message channel with a user. The backend matches
   * a DM by its two members, so both participants always resolve to the same channel.
   * @param workspaceId   Workspace used if a new DM must be created.
   * @param targetUserId  The user to start a DM with.
   * @returns Observable of the DM channel (with otherUserId set).
   */
  openDm(workspaceId: string, targetUserId: string): Observable<ChannelDto> {
    return this.http.post<ChannelDto>(
      `${this.apiUrl}/dm/${targetUserId}`, {}, { params: { workspaceId } });
  }

  /**
   * Opens (find-or-create) a group direct message with 2–7 other people. The backend matches a
   * group by its exact member set, so reopening the same people returns the same channel.
   * @param workspaceId Workspace used if a new group must be created.
   * @param memberIds   The other participants (the caller is added server-side).
   * @returns Observable of the group DM channel.
   */
  openGroupDm(workspaceId: string, memberIds: string[]): Observable<ChannelDto> {
    return this.http.post<ChannelDto>(`${this.apiUrl}/group-dm`, { workspaceId, memberIds });
  }
}
