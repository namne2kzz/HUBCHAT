/** A microphone, speaker or camera the browser is willing to name. */
export interface MediaDeviceOption {
  /** `deviceId` from the MediaDevices API. Empty string means "system default". */
  id: string;
  /** Human label. Browsers hide real labels until permission is granted. */
  label: string;
}

/**
 * What the user chose on the pre-join screen, handed to the room when they join.
 *
 * Camera fields exist from the start even though only audio is wired up: the pre-join screen
 * is the only place these are chosen, and adding them later would mean re-laying it out.
 */
export interface CallPreviewChoice {
  /** Selected microphone `deviceId`, or empty for the system default. */
  microphoneId: string;
  /** Selected speaker `deviceId`, or empty. Ignored by browsers without `setSinkId`. */
  speakerId: string;
  /** Selected camera `deviceId`, or empty. */
  cameraId: string;
  /** Join with the microphone off. */
  micMuted: boolean;
  /** Join with the camera off. Always true until video ships. */
  cameraOff: boolean;
}

/** Why a device could not be opened — each needs different wording on screen. */
export type MediaError =
  /** The user (or a policy) refused the permission prompt. */
  | 'denied'
  /** No such device exists. */
  | 'missing'
  /** A device exists but another app holds it. */
  | 'busy'
  /** Anything else, including browsers too old for getUserMedia. */
  | 'unknown';

/** Where a video track comes from. Audio has no equivalent: a screen share carries its own. */
export type VideoSource = 'camera' | 'screen';

/**
 * Lifecycle of a call room, as the UI needs to tell it apart.
 *
 * `ringing` and `incoming` only occur for a direct 1-1 call. A scheduled or channel meeting is
 * joined, not rung: it goes straight from `preview` to `connecting`.
 */
export type CallState =
  /** Nothing in progress. */
  | 'idle'
  /** The pre-join dialog is open; nothing has been joined or rung yet. */
  | 'preview'
  /** We placed a 1-1 call and are waiting for the other side to pick up. */
  | 'ringing'
  /** Someone is calling us. */
  | 'incoming'
  /** Credentials accepted, media not flowing yet. */
  | 'connecting'
  /** In the room. */
  | 'connected'
  /** Leaving: tearing down tracks and the room. */
  | 'ending';

/** Why a room exists. Decides whether joining rings anyone and what the UI calls it. */
export type CallKind =
  /** One person rings one other person. */
  | 'direct'
  /** A room attached to a channel; members join rather than being rung. */
  | 'channel'
  /** A room attached to a calendar event. */
  | 'meeting';

/**
 * One person in a call room, including the local user.
 *
 * Kept flat rather than split into "me" and "them" so a 1-1 call and a ten-person meeting render
 * through the same list — the difference is its length.
 */
export interface CallParticipant {
  /** HUB user id. Matches directory and presence ids. */
  userId: string;
  /** Display name at join time. */
  name: string;
  /** Avatar colour class, as used elsewhere in the app. */
  avatarClass: string;
  /** Uploaded picture, or null to fall back to `avatarClass`. */
  avatarUrl: string | null;
  /** True for the local user. Exactly one participant has this set. */
  isLocal: boolean;
  /** False when this person has muted themselves. */
  micOn: boolean;
  /** True when this person is publishing camera video. */
  cameraOn: boolean;
  /** True while this person has their hand raised. */
  handRaised: boolean;
  /** True when this person owns the channel, and so may mute others. */
  isHost: boolean;
  /** True when this person is publishing a screen share. */
  screenSharing: boolean;
  /** True while this person is the loudest speaker, for the active-speaker frame. */
  speaking: boolean;
  /** 0–1, smoothed. Drives the level meter beside the name. */
  audioLevel: number;
  /** Connection quality as the SFU reports it; `unknown` before the first sample. */
  quality: 'excellent' | 'good' | 'poor' | 'lost' | 'unknown';
}

/** A room the user can be in. One per call, whatever its size. */
export interface CallRoom {
  /** Server-assigned room name, unique per call. */
  id: string;
  /** What kind of call this is. */
  kind: CallKind;
  /** The channel this call belongs to, when it has one. */
  channelId?: string;
  /** Title shown in the call window — a person's name, or a channel or meeting name. */
  title: string;
}

/** What the server hands back when a user is allowed into a room. */
export interface CallToken {
  /** The room to connect to. */
  room: CallRoom;
  /** Signed access token for the SFU, scoped to this user and room. */
  token: string;
  /** WebSocket URL of the SFU. Comes from the server so deployments can move it. */
  serverUrl: string;
}

/** A call signal pushed over SignalR: someone started, ended or declined a channel call. */
export interface CallSignalEvent {
  /** Channel the signal is about. */
  channelId: string;
  /** Who sent it. */
  byUserId: string;
}

/** Somebody asking this user to join a call, in a channel they may not belong to yet. */
export interface CallInviteEvent extends CallSignalEvent {
  /** The meeting's name, so the prompt can say what is being joined. Null for a plain call. */
  eventTitle: string | null;
}
