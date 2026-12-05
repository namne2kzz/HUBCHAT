import { computed, inject, Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
// Types only: `import type` is erased, so the SDK is not in this chunk. The runtime objects
// arrive through the dynamic import in join(), which keeps ~600 kB out of the chat bundle for
// everyone who never places a call.
import type {
  ConnectionState, DisconnectReason, LocalTrackPublication,
  Participant, RemoteParticipant, RemoteTrackPublication, Room, Track,
} from 'livekit-client';
import type { ConnectionQuality as LkConnectionQuality } from 'livekit-client';
import { ConfigService } from '../core/services/config.service';
import { RealtimeService } from './realtime.service';
import { DirectoryService } from './directory.service';
import { ChannelService } from './channel.service';
import {
  CallKind, CallParticipant, CallPreviewChoice, CallRoom, CallState,
} from '../models/call.model';

/** Response of POST /api/v1/calls/token. */
interface CallTokenResponse {
  room: string;
  token: string;
  serverUrl: string;
  maxParticipants: number;
}

/** Avatar colours, matching the palette the rest of the app assigns by user id. */
const AVATAR_CLASSES = [
  'bg-violet-600', 'bg-sky-700', 'bg-emerald-700', 'bg-amber-700',
  'bg-rose-600', 'bg-indigo-600', 'bg-teal-700', 'bg-fuchsia-700',
];

/**
 * Drives a call: gets a token, joins the SFU room, and keeps a participant list in signals.
 *
 * Built around a room rather than a pair of people. A 1-1 call is a room with two participants,
 * so nothing here needs to change when a third person joins, when video is added, or when a
 * screen is shared — those are extra tracks and extra rows, not a different call.
 */
@Injectable({ providedIn: 'root' })
export class CallService {
  private readonly http     = inject(HttpClient);
  private readonly config   = inject(ConfigService);
  private readonly realtime = inject(RealtimeService);
  private readonly directory = inject(DirectoryService);
  private readonly channels  = inject(ChannelService);

  /** Avatar colour and picture per user id, filled from the directory as people join. */
  private readonly faces = signal<Record<string, { avatarClass: string; avatarUrl: string | null }>>({});

  /** Where the call is in its lifecycle. */
  readonly state = signal<CallState>('idle');
  /** The room being joined or held, or null when idle. */
  readonly room = signal<CallRoom | null>(null);
  /** Everyone in the room, local user included. */
  readonly participants = signal<CallParticipant[]>([]);
  /** Why the last attempt failed, for the UI to show. Cleared on the next attempt. */
  readonly error = signal<string | null>(null);
  /**
   * Whether the call is collapsed to the floating bar. Here rather than in the window, because
   * pressing Call again from the channel has to bring the window back, and that button lives
   * in a different component.
   */
  readonly minimised = signal(false);

  /** True when the local user has muted themselves. */
  readonly micMuted = computed(() => !(this.participants().find(p => p.isLocal)?.micOn ?? true));
  /** True while the local user is sharing their screen. */
  readonly screenSharing = computed(() => this.participants().find(p => p.isLocal)?.screenSharing ?? false);

  /**
   * Identities with a hand up.
   *
   * Carried over LiveKit's data channel rather than the server: a raised hand only means
   * anything to the people in the room, and it should disappear with the call rather than
   * outlive it. The cost is that it is not restored on reconnect, which is the right trade
   * for something this transient.
   */
  private readonly raisedHands = signal<ReadonlySet<string>>(new Set());

  /** Channel owner's user id — the host, who may mute others. Null until the call is joined. */
  private readonly hostId = signal<string | null>(null);

  /** True while the local user has their hand up. */
  readonly handRaised = computed(() => this.participants().find(p => p.isLocal)?.handRaised ?? false);

  /** True when the local user is the host, and so may mute other people. */
  readonly isHost = computed(() => this.participants().find(p => p.isLocal)?.isHost ?? false);
  /** True once a connection is being established or held. */
  readonly inCall = computed(() => this.state() === 'connected' || this.state() === 'connecting');

  private lkRoom?: Room;
  /** Element remote audio attaches to. Audio has no visual host, so the service owns one. */
  private audioHost?: HTMLElement;

  /**
   * Live camera track per participant identity, for the tiles to attach.
   *
   * A plain signal of tracks rather than of elements: the tile owns its `<video>`, and the
   * service only says which track belongs in it. Bumped on every publish and unpublish.
   */
  readonly videoTracks = signal<Record<string, Track>>({});

  /**
   * Joins the call room for a channel, asking the server for a token first.
   * @param channelId Channel whose call to join.
   * @param title Name shown in the call window.
   * @param kind What kind of call this is.
   * @param choice Devices chosen on the pre-join screen.
   * @returns Resolves once connected, or after the failure has been recorded in `error`.
   */
  async join(channelId: string, title: string, kind: CallKind, choice: CallPreviewChoice): Promise<void> {
    this.error.set(null);
    this.minimised.set(false);
    this.state.set('connecting');

    let grant: CallTokenResponse;
    try {
      grant = await firstValueFrom(
        this.http.post<CallTokenResponse>(`${this.config.apiBaseUrl}/calls/token`, { channelId }),
      );
    } catch {
      this.fail('Could not start the call. You may not have access to this conversation.');
      return;
    }

    this.room.set({ id: grant.room, kind, channelId, title });

    // Whoever created the channel hosts its call. Read once at join: membership can change
    // during a call, but who owns it does not.
    this.hostId.set(this.channels.findById(channelId)?.createdBy ?? null);

    const lk = await import('livekit-client');
    const room = new lk.Room({
      adaptiveStream: true,
      // Audio-only today, but this costs nothing and matters the moment video lands.
      dynacast: true,
    });
    this.lkRoom = room;
    this.wire(room, lk);

    try {
      await room.connect(grant.serverUrl, grant.token);
      await room.localParticipant.setMicrophoneEnabled(
        !choice.micMuted,
        choice.microphoneId ? { deviceId: { exact: choice.microphoneId } } : undefined,
      );
      if (!choice.cameraOff) {
        // A refused camera must not fail the whole join: the call is still worth having
        // with audio only, and the toolbar button lets them try again once in.
        await room.localParticipant.setCameraEnabled(
          true,
          choice.cameraId ? { deviceId: { exact: choice.cameraId } } : undefined,
        ).catch(() => { /* joined without video */ });
      }
      if (choice.speakerId) {
        await room.switchActiveDevice('audiooutput', choice.speakerId).catch(() => { /* unsupported */ });
      }

      this.state.set('connected');
      this.sync();
      // Tell the channel a call is open, so other members can join rather than guess.
      await this.realtime.ringChannel(channelId);
    } catch {
      // The usual cause is a network blocking WebRTC outright, which no retry will fix.
      this.fail('Could not connect. Your network may be blocking calls.');
      await this.teardown();
    }
  }

  /** Leaves the room and tells the channel. Safe to call when not in a call. */
  async leave(): Promise<void> {
    const channelId = this.room()?.channelId;
    this.state.set('ending');
    await this.teardown();
    if (channelId) await this.realtime.endCall(channelId).catch(() => { /* already gone */ });
  }

  /**
   * Raises or lowers the local hand, telling everyone in the room.
   *
   * The local state is set straight away rather than waiting for the echo: LiveKit does not
   * deliver a sender its own data messages, so the raiser would otherwise see nothing happen.
   * @returns Resolves once the signal has been published.
   */
  async toggleHand(): Promise<void> {
    const room = this.lkRoom;
    const me = room?.localParticipant.identity;
    if (!room || !me) return;

    const up = !this.raisedHands().has(me);
    this.setHand(me, up);
    await this.publishSignal({ kind: 'hand', up });
    this.sync();
  }

  /**
   * Asks one person to mute themselves. Host only.
   *
   * The SFU cannot mute somebody else's track on their behalf from a client, so this is a
   * request their own client honours — the same way every meeting app does it. Someone who
   * ignored it could unmute again, which is why this is "mute", not "silence".
   * @param userId Who to mute.
   * @returns Resolves once the request has been published.
   */
  async muteParticipant(userId: string): Promise<void> {
    if (!this.isHost()) return;
    await this.publishSignal({ kind: 'mute', target: userId });
  }

  /** Sends one control message to everyone in the room. */
  private async publishSignal(payload: CallSignal): Promise<void> {
    const room = this.lkRoom;
    if (!room) return;
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    // Reliable: a dropped hand-raise would leave the hand up on other screens for good.
    await room.localParticipant.publishData(bytes, { reliable: true })
      .catch(() => { /* the room went away mid-signal */ });
  }

  /** Records one person's hand state. */
  private setHand(identity: string, up: boolean): void {
    this.raisedHands.update(prev => {
      const next = new Set(prev);
      if (up) next.add(identity); else next.delete(identity);
      return next;
    });
  }

  /** Toggles the local microphone. @returns Resolves once the change is published. */
  async toggleMic(): Promise<void> {
    const lp = this.lkRoom?.localParticipant;
    if (!lp) return;
    await lp.setMicrophoneEnabled(!lp.isMicrophoneEnabled);
    this.sync();
  }

  /**
   * Toggles the local camera.
   *
   * Turning it on can be refused (blocked permission, camera busy elsewhere), which leaves the
   * call running audio-only rather than dropping it.
   * @returns Resolves once the change is published, or after a refusal has been recorded.
   */
  async toggleCamera(): Promise<void> {
    const lp = this.lkRoom?.localParticipant;
    if (!lp) return;

    const turningOn = !lp.isCameraEnabled;
    try {
      await lp.setCameraEnabled(turningOn);
      this.error.set(null);
    } catch {
      if (turningOn) this.error.set('Could not start your camera. Check it is not in use by another app.');
    }
    this.sync();
  }

  /**
   * Starts or stops sharing the screen.
   *
   * The browser's own picker decides what is shared, and cancelling it is an ordinary choice
   * rather than a failure — the call carries on either way.
   * @returns Resolves once the change is published, or after a refusal has been recorded.
   */
  async toggleScreenShare(): Promise<void> {
    const lp = this.lkRoom?.localParticipant;
    if (!lp) return;

    const turningOn = !lp.isScreenShareEnabled;
    try {
      // audio: true offers to share tab sound too; the browser only honours it where supported.
      await lp.setScreenShareEnabled(turningOn, { audio: true });
      this.error.set(null);
    } catch (err) {
      // Dismissing the picker raises NotAllowedError, which is a decision, not a problem.
      const name = (err as { name?: string })?.name;
      if (turningOn && name !== 'NotAllowedError') {
        this.error.set('Could not share your screen.');
      }
    }
    this.sync();
  }

  /**
   * Switches a device mid-call, so a headset plugged in after joining can be used.
   * @param kind Which device to change.
   * @param deviceId The device to switch to.
   * @returns Resolves once the change is applied, or silently if the browser refuses it.
   */
  async switchDevice(kind: 'audioinput' | 'audiooutput', deviceId: string): Promise<void> {
    // setSinkId is missing on Firefox and Safari, where output stays on the system default.
    await this.lkRoom?.switchActiveDevice(kind, deviceId).catch(() => { /* unsupported */ });
  }

  /**
   * Gives the service an element to attach remote audio to.
   * @param host The element, or undefined to detach.
   */
  setAudioHost(host: HTMLElement | undefined): void {
    this.audioHost = host;
  }

  /**
   * Subscribes to the room events that change what the UI shows.
   * @param room The connected room.
   * @param lk The dynamically imported SDK, for its enums.
   */
  private wire(room: Room, lk: typeof import('livekit-client')): void {
    const { RoomEvent, Track: LkTrack, ConnectionState: LkState, DisconnectReason: LkReason } = lk;
    const resync = (): void => this.sync();

    room
      .on(RoomEvent.ParticipantConnected, resync)
      .on(RoomEvent.ParticipantDisconnected, resync)
      .on(RoomEvent.TrackMuted, resync)
      .on(RoomEvent.TrackUnmuted, resync)
      // The local camera never arrives as a subscription — the publisher does not subscribe to
      // itself — so the local tile only ever gets a picture through these two.
      .on(RoomEvent.LocalTrackPublished, (pub: LocalTrackPublication) => {
        if (pub.track && pub.kind === LkTrack.Kind.Video) {
          this.putVideo(room.localParticipant.identity, pub.track);
        }
        this.sync();
      })
      .on(RoomEvent.LocalTrackUnpublished, (pub: LocalTrackPublication) => {
        if (pub.track && pub.kind === LkTrack.Kind.Video) {
          this.dropVideo(room.localParticipant.identity, pub.track);
        }
        this.sync();
      })
      // Last one wins: only one screen is on the stage at a time, so somebody else starting to
      // share stops ours. TrackPublished fires as soon as the publication is announced, before
      // we subscribe to it, which is the earliest point we can stand down.
      .on(RoomEvent.TrackPublished, (pub: RemoteTrackPublication) => {
        if (pub.source === LkTrack.Source.ScreenShare && room.localParticipant.isScreenShareEnabled) {
          void room.localParticipant.setScreenShareEnabled(false)
            .catch(() => { /* already stopped */ });
          this.error.set('Someone else started sharing, so your screen share stopped.');
        }
        this.sync();
      })
      .on(RoomEvent.DataReceived, (payload: Uint8Array, participant?: RemoteParticipant) => {
        const signal = parseSignal(payload);
        if (!signal || !participant) return;

        if (signal.kind === 'hand') {
          this.setHand(participant.identity, signal.up);
          this.sync();
          return;
        }

        // Only the host may ask, and only our own client can act on it: muting someone else's
        // track from here is not something the SFU allows a participant to do.
        if (signal.target === room.localParticipant.identity && participant.identity === this.hostId()) {
          void room.localParticipant.setMicrophoneEnabled(false)
            .then(() => {
              this.error.set('The host muted you.');
              this.sync();
            })
            .catch(() => { /* already muted */ });
        }
      })
      .on(RoomEvent.ParticipantDisconnected, (participant: RemoteParticipant) => {
        // A hand belongs to someone in the room; leaving puts it down.
        this.setHand(participant.identity, false);
        this.sync();
      })
      .on(RoomEvent.ActiveSpeakersChanged, resync)
      .on(RoomEvent.ConnectionQualityChanged, resync)
      .on(RoomEvent.TrackSubscribed, (track: Track, _pub, participant: RemoteParticipant) => {
        // Remote audio has to be in the DOM to play. A container the service owns keeps playback
        // alive while the user navigates away from the call window.
        if (track.kind === LkTrack.Kind.Audio) this.audioHost?.appendChild(track.attach());
        else if (track.kind === LkTrack.Kind.Video) this.putVideo(participant.identity, track);
        this.sync();
      })
      .on(RoomEvent.TrackUnsubscribed, (track: Track, _pub, participant: RemoteParticipant) => {
        track.detach().forEach(el => el.remove());
        if (track.kind === LkTrack.Kind.Video) this.dropVideo(participant.identity, track);
        this.sync();
      })
      .on(RoomEvent.ConnectionStateChanged, (s: ConnectionState) => {
        if (s === LkState.Reconnecting) this.state.set('connecting');
        else if (s === LkState.Connected) this.state.set('connected');
      })
      .on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
        if (reason === LkReason.ROOM_DELETED) this.error.set('The call ended.');
        void this.teardown();
      });
  }

  /**
   * Records a participant's video track so their tile can attach it.
   *
   * Keyed by source as well as identity: one person can publish a camera and a screen at the
   * same time, and keying on identity alone made the second publish overwrite the first.
   */
  private putVideo(identity: string, track: Track): void {
    this.videoTracks.update(v => ({ ...v, [videoKey(identity, track)]: track }));
  }

  /** Forgets one of a participant's video tracks, so that tile falls back to the avatar. */
  private dropVideo(identity: string, track: Track): void {
    this.videoTracks.update(v => {
      const next = { ...v };
      delete next[videoKey(identity, track)];
      return next;
    });
  }

  /** Rebuilds the participant list from the room's current state. */
  private sync(): void {
    const room = this.lkRoom;
    if (!room) return;

    const speaking = new Set(room.activeSpeakers.map(p => p.identity));
    const toRow = (p: Participant, isLocal: boolean): CallParticipant => ({
      userId: p.identity,
      name: p.name || 'Someone',
      avatarClass: this.faces()[p.identity]?.avatarClass ?? avatarFor(p.identity),
      avatarUrl: this.faces()[p.identity]?.avatarUrl ?? null,
      isLocal,
      micOn: p.isMicrophoneEnabled,
      cameraOn: p.isCameraEnabled,
      screenSharing: p.isScreenShareEnabled,
      speaking: speaking.has(p.identity),
      audioLevel: p.audioLevel,
      quality: mapQuality(p.connectionQuality),
      handRaised: this.raisedHands().has(p.identity),
      isHost: p.identity === this.hostId(),
    });

    this.loadFaces([room.localParticipant.identity,
                    ...[...room.remoteParticipants.values()].map(p => p.identity)]);

    this.participants.set([
      toRow(room.localParticipant, true),
      ...[...room.remoteParticipants.values()].map(p => toRow(p, false)),
    ]);
  }

  /**
   * Fetches avatar colour and picture for anyone in the call not already known.
   *
   * Without this a call falls back to a colour hashed from the user id, which is stable but has
   * nothing to do with the colour the person picked in DASHBOARD.
   * @param ids Identities currently in the room.
   */
  private loadFaces(ids: readonly string[]): void {
    const known = this.faces();
    const missing = [...new Set(ids)].filter(id => !(id in known));
    if (!missing.length) return;

    // Claim them first: sync() runs on every participant event, and without this the same
    // request goes out several times before the first one answers.
    this.faces.update(f => {
      const next = { ...f };
      missing.forEach(id => { next[id] = { avatarClass: avatarFor(id), avatarUrl: null }; });
      return next;
    });

    this.directory.getUsers(missing).subscribe({
      next: users => {
        this.faces.update(f => {
          const next = { ...f };
          users.forEach(u => { next[u.id] = { avatarClass: u.avatarClass, avatarUrl: u.avatarUrl }; });
          return next;
        });
        this.sync();
      },
      error: () => { /* the hashed colour already in place is a fine fallback */ },
    });
  }

  /** Records a failure and returns to idle. */
  private fail(message: string): void {
    this.error.set(message);
    this.state.set('idle');
    this.room.set(null);
  }

  /** Disconnects and clears all state. Idempotent. */
  private async teardown(): Promise<void> {
    const room = this.lkRoom;
    this.lkRoom = undefined;
    if (room) {
      room.removeAllListeners();
      await room.disconnect().catch(() => { /* already disconnected */ });
    }
    // Leftover audio elements play nothing and accumulate across calls.
    while (this.audioHost?.firstChild) this.audioHost.removeChild(this.audioHost.firstChild);
    this.videoTracks.set({});
    this.raisedHands.set(new Set());
    this.hostId.set(null);
    this.participants.set([]);
    this.room.set(null);
    this.minimised.set(false);
    this.state.set('idle');
  }
}

/**
 * Maps the SFU's quality enum onto the model's.
 *
 * Compares strings rather than enum members: the enum's values ARE these strings, and reaching
 * for the runtime enum here would pull the SDK back into this chunk.
 */
function mapQuality(q: LkConnectionQuality): CallParticipant['quality'] {
  switch (q as string) {
    case 'excellent': return 'excellent';
    case 'good':      return 'good';
    case 'poor':      return 'poor';
    case 'lost':      return 'lost';
    default:          return 'unknown';
  }
}

/** Control messages exchanged over the room's data channel. */
type CallSignal =
  | { kind: 'hand'; up: boolean }
  | { kind: 'mute'; target: string };

/**
 * Reads one data-channel message.
 *
 * Anything in the room can publish bytes, so this validates the shape rather than trusting it:
 * a malformed or unknown payload is ignored instead of throwing inside an event handler.
 * @param payload Raw bytes from the data channel.
 * @returns The signal, or null when it is not one we act on.
 */
function parseSignal(payload: Uint8Array): CallSignal | null {
  try {
    const raw: unknown = JSON.parse(new TextDecoder().decode(payload));
    if (typeof raw !== 'object' || raw === null) return null;

    const sig = raw as Partial<CallSignal> & { kind?: string };
    if (sig.kind === 'hand' && typeof (sig as { up?: unknown }).up === 'boolean') {
      return { kind: 'hand', up: (sig as { up: boolean }).up };
    }
    if (sig.kind === 'mute' && typeof (sig as { target?: unknown }).target === 'string') {
      return { kind: 'mute', target: (sig as { target: string }).target };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Key for one video track: a participant can publish a camera and a screen at once, so the
 * identity alone does not identify the track.
 * @param identity Participant identity.
 * @param track The published video track.
 * @returns Key of the form `identity|source`.
 */
export function videoKey(identity: string, track: Track): string {
  return `${identity}|${track.source}`;
}

/** Last-resort colour when the directory has not answered yet. Stable per user id. */
function avatarFor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return AVATAR_CLASSES[hash % AVATAR_CLASSES.length];
}
