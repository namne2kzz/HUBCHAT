import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnDestroy,
  computed, effect, inject, signal, viewChild,
} from '@angular/core';
import { CallService } from '../../services/call.service';
import { MediaDevicesService } from '../../core/services/media-devices.service';
import { AppDropdownComponent } from '../app-dropdown/app-dropdown.component';
import { DropdownOption } from '../../models/dropdown.model';
import { StorageService } from '../../core/services/storage.service';
import { UserAvatarComponent } from '../user-avatar/user-avatar.component';
import { VideoTrackDirective } from './video-track.directive';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ChannelService } from '../../services/channel.service';
import { DirectoryService } from '../../services/directory.service';
import { RealtimeService } from '../../services/realtime.service';
import { DirectoryUser } from '../../models/directory.model';
import type { Track } from 'livekit-client';

/** Where the collapsed bar was last dropped. */
const BAR_POS_KEY = 'hub_call_bar_pos';
/** Smallest gap the bar keeps from any edge, so it never sits half off-screen. */
const EDGE_GAP = 8;

/**
 * Keeps a dragged position inside the window.
 * @param right Distance from the right edge.
 * @param bottom Distance from the bottom edge.
 * @param el The bar, for its size.
 * @returns The position, clamped so the whole bar stays visible.
 */
function clampToViewport(right: number, bottom: number, el: HTMLElement): { right: number; bottom: number } {
  const maxRight  = Math.max(EDGE_GAP, window.innerWidth  - el.offsetWidth  - EDGE_GAP);
  const maxBottom = Math.max(EDGE_GAP, window.innerHeight - el.offsetHeight - EDGE_GAP);
  return {
    right:  Math.min(Math.max(right,  EDGE_GAP), maxRight),
    bottom: Math.min(Math.max(bottom, EDGE_GAP), maxBottom),
  };
}

/**
 * The call itself: who is in it, who is talking, and how to leave.
 *
 * A grid of participants rather than a two-person layout, so one person joining a 1-1 call does
 * not change the screen's structure — the tiles just get smaller. Video drops into the same
 * tiles when it ships; a screen share becomes a wide tile among them.
 */
@Component({
  selector: 'app-call-window',
  standalone: true,
  imports: [AppDropdownComponent, UserAvatarComponent, VideoTrackDirective],
  templateUrl: './call-window.component.html',
  styleUrl: './call-window.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CallWindowComponent implements OnDestroy {
  private readonly calls = inject(CallService);
  private readonly channels  = inject(ChannelService);
  private readonly directory = inject(DirectoryService);
  private readonly realtime  = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);

  /** Container remote audio elements are attached to. Hidden; audio needs no visible host. */
  private readonly audioHost = viewChild<ElementRef<HTMLDivElement>>('audioHost');

  protected readonly room         = this.calls.room;
  protected readonly participants = this.calls.participants;
  protected readonly state        = this.calls.state;
  protected readonly micMuted     = this.calls.micMuted;
  protected readonly error        = this.calls.error;

  /** True while the local camera is publishing. */
  protected readonly cameraOn = computed(
    () => this.participants().find(p => p.isLocal)?.cameraOn ?? false);

  /** True while the local user is sharing their screen. */
  protected readonly screenSharing = this.calls.screenSharing;
  /** True while the local user has their hand up. */
  protected readonly handRaised = this.calls.handRaised;
  /** True when the local user hosts this call, and so may mute others. */
  protected readonly isHost = this.calls.isHost;

  /**
   * The camera track to show in a tile, if that person has one.
   *
   * Only the camera: a screen share is published by the same person but gets its own wide
   * tile, so it must not replace their face.
   * @param userId Participant identity.
   * @returns The track, or undefined to fall back to the avatar.
   */
  protected videoOf(userId: string): Track | undefined {
    return this.calls.videoTracks()[`${userId}|camera`];
  }

  /** The screen share on the stage, if there is one. Only ever one — the newest wins. */
  protected readonly screenShares = computed(() => {
    const people = this.participants();
    return Object.entries(this.calls.videoTracks())
      .filter(([key]) => key.endsWith('|screen_share'))
      .map(([key, track]) => {
        const identity = key.slice(0, key.lastIndexOf('|'));
        const person = people.find(p => p.userId === identity);
        // "You are" rather than "{name} is": the local row would otherwise read "You is sharing".
        return {
          key, track,
          label: person?.isLocal ? 'You are sharing' : `${person?.name ?? 'Someone'} is sharing`,
        };
      });
  });

  /** Collapsed to a bar, so a call can continue while the user reads another channel. */
  protected readonly minimised = this.calls.minimised;

  /** Seconds since the call connected, for the duration readout. */
  protected readonly elapsed = signal(0);

  protected readonly connecting = computed(() => this.state() === 'connecting');

  /** Tile sizing follows the headcount: two people get big tiles, eight get small ones. */
  protected readonly columns = computed(() => {
    const n = this.participants().length;
    if (n <= 1) return 1;
    if (n <= 4) return 2;
    return 3;
  });

  /** mm:ss, or h:mm:ss once a call passes an hour. */
  protected readonly duration = computed(() => {
    const total = this.elapsed();
    const s = total % 60;
    const m = Math.floor(total / 60) % 60;
    const h = Math.floor(total / 3600);
    const pad = (n: number): string => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  });

  // ── Side panel ────────────────────────────────────────────────────────────
  private readonly media = inject(MediaDevicesService);

  /** Which side panel is open, or null when the grid has the full width. */
  protected readonly panel = signal<'people' | 'settings' | null>(null);

  protected readonly microphones = this.media.microphones;
  protected readonly speakers    = this.media.speakers;

  /** Device chosen in the panel; empty means the system default. */
  protected readonly micId = signal('');
  protected readonly spkId = signal('');

  /**
   * Choices for a device picker. Values are indices because the shared dropdown keys on
   * numbers while a `deviceId` is a string; -1 is "system default".
   * @param devices Devices to offer.
   * @param empty Label when there are none.
   * @returns Options for the dropdown.
   */
  private toOptions(devices: readonly { id: string; label: string }[], empty: string): DropdownOption[] {
    if (!devices.length) return [{ value: -1, label: empty }];
    return [{ value: -1, label: 'Default' },
            ...devices.map((d, i) => ({ value: i, label: d.label }))];
  }

  protected readonly micOptions = computed(() => this.toOptions(this.microphones(), 'No microphone'));
  protected readonly spkOptions = computed(() => this.toOptions(this.speakers(), 'No speaker'));

  protected readonly micIndex = computed(() => {
    const i = this.microphones().findIndex(d => d.id === this.micId());
    return i < 0 ? -1 : i;
  });

  protected readonly spkIndex = computed(() => {
    const i = this.speakers().findIndex(d => d.id === this.spkId());
    return i < 0 ? -1 : i;
  });

  /** How many people are in the call, for the panel's heading. */
  protected readonly headcount = computed(() => this.participants().length);

  /**
   * Opens a panel, or closes it when it is already the open one.
   * @param which The panel to toggle.
   */
  protected togglePanel(which: 'people' | 'settings'): void {
    this.panel.update(p => (p === which ? null : which));
    if (this.panel() === 'settings') void this.media.refreshDevices();
  }

  /** @param i Index chosen in the microphone picker, or -1 for the default. */
  protected onMicPicked(i: number | null): void {
    const id = i === null || i < 0 ? '' : this.microphones()[i]?.id ?? '';
    this.micId.set(id);
    if (id) void this.calls.switchDevice('audioinput', id);
  }

  /** @param i Index chosen in the speaker picker, or -1 for the default. */
  protected onSpeakerPicked(i: number | null): void {
    const id = i === null || i < 0 ? '' : this.speakers()[i]?.id ?? '';
    this.spkId.set(id);
    if (id) void this.calls.switchDevice('audiooutput', id);
  }

  // ── Dragging the collapsed bar ────────────────────────────────────────────
  private readonly storage = inject(StorageService);

  /**
   * Where the collapsed bar sits, in pixels from the viewport's right and bottom edges.
   *
   * Anchored to the far corner rather than to top/left so the bar keeps its place when the
   * window is resized. Remembered because the spot that is out of the way is a property of
   * the person's layout, not of one call.
   */
  protected readonly barPos = signal(
    this.storage.get<{ right: number; bottom: number }>(BAR_POS_KEY) ?? { right: 16, bottom: 16 });

  /** True while a drag is in progress, to tell a drag apart from a click. */
  private dragging = false;

  /**
   * Starts dragging the collapsed bar.
   * @param e The pointer event that began the drag.
   */
  protected startDrag(e: PointerEvent): void {
    // Leaving the X alone: a drag that starts on it would make the bar impossible to close.
    if ((e.target as HTMLElement).closest('.cw-bar-leave')) return;

    const start = { x: e.clientX, y: e.clientY, ...this.barPos() };
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    this.dragging = false;

    const move = (ev: PointerEvent): void => {
      const dx = start.x - ev.clientX;
      const dy = start.y - ev.clientY;
      // A few pixels of slack, so a slightly shaky click still counts as a click.
      if (!this.dragging && Math.abs(dx) + Math.abs(dy) < 4) return;
      this.dragging = true;
      this.barPos.set(clampToViewport(start.right + dx, start.bottom + dy, el));
    };

    const up = (): void => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      if (this.dragging) this.storage.set(BAR_POS_KEY, this.barPos());
    };

    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  /** Expands the call, unless the click was the end of a drag. */
  protected onBarClick(): void {
    if (this.dragging) {
      this.dragging = false;
      return;
    }
    this.toggleMinimised();
  }

  private timer?: ReturnType<typeof setInterval>;

  constructor() {
    // The host must reach the service before the first remote track arrives, and a minimise
    // re-creates the element, so this follows the signal rather than running once.
    effect(() => this.calls.setAudioHost(this.audioHost()?.nativeElement));

    // Before the panel is ever opened: the signals start empty, and refreshing only on open
    // meant the first click rendered a one-row list while enumerateDevices was still in flight.
    void this.media.refreshDevices();

    this.timer = setInterval(() => {
      if (this.state() === 'connected') this.elapsed.update(v => v + 1);
    }, 1000);
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
    this.calls.setAudioHost(undefined);
  }

  /** Turns the local camera on or off. */
  protected toggleCamera(): void {
    void this.calls.toggleCamera();
  }

  /** Starts or stops sharing the screen. */
  protected toggleScreenShare(): void {
    void this.calls.toggleScreenShare();
  }

  /** Raises or lowers the local hand. */
  protected toggleHand(): void {
    void this.calls.toggleHand();
  }

  // ── Inviting ─────────────────────────────────────────────────────────────────
  /** Whether the invite picker is open under the attendee list. */
  protected readonly inviteOpen = signal(false);
  /** Search text for the invite picker. */
  protected readonly inviteQuery = signal('');
  /** Everyone in the workspace, loaded the first time Invite is opened. */
  private readonly inviteCandidates = signal<DirectoryUser[]>([]);
  /** Who has already been invited this call, so the row can say so. */
  protected readonly invitedIds = signal<ReadonlySet<string>>(new Set());

  /**
   * People who can still be invited: everyone in the workspace who is not already here.
   *
   * Capped at eight rows — the panel is narrow, and the search is how you find somebody
   * further down.
   */
  protected readonly inviteMatches = computed(() => {
    const here = new Set(this.participants().map(p => p.userId));
    const q = this.inviteQuery().toLowerCase().trim();
    return this.inviteCandidates()
      .filter(u => !here.has(u.id) && (!q || u.name.toLowerCase().includes(q)))
      .slice(0, 8);
  });

  /** Opens the picker, loading the workspace list the first time it is needed. */
  protected openInvite(): void {
    this.inviteOpen.set(true);
    if (this.inviteCandidates().length) return;

    const workspaceId = this.channels.findById(this.room()?.channelId ?? '')?.workspaceId;
    if (!workspaceId) return;

    this.directory.listWorkspaceMembers(workspaceId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: users => this.inviteCandidates.set(users),
        error: () => { /* the picker just stays empty */ },
      });
  }

  /** Sends one invite. @param user Who to invite. */
  protected invite(user: DirectoryUser): void {
    const channelId = this.room()?.channelId;
    if (!channelId) return;

    // Marked straight away: the invite is fire-and-forget, so there is no reply to wait for.
    this.invitedIds.update(prev => new Set(prev).add(user.id));
    void this.realtime.inviteToCall(channelId, user.id, this.room()?.title ?? null);
  }

  /** @param e Input event from the invite search box. */
  protected onInviteQuery(e: Event): void {
    this.inviteQuery.set((e.target as HTMLInputElement).value);
  }

  /** Asks one person to mute themselves. Host only. @param userId Who to mute. */
  protected muteParticipant(userId: string): void {
    void this.calls.muteParticipant(userId);
  }

  /** Clears the message banner. The call itself is unaffected. */
  protected dismissError(): void {
    this.calls.error.set(null);
  }

  protected toggleMic(): void {
    void this.calls.toggleMic();
  }

  protected leave(): void {
    void this.calls.leave();
  }

  protected toggleMinimised(): void {
    this.minimised.update(v => !v);
  }
}
