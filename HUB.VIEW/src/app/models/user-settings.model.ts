/** User-chosen presence status shown to others. Maps to the server PresenceStatus enum. */
export type UserStatus = 'Active' | 'Away' | 'DoNotDisturb';

/** Numeric PresenceStatus values expected by the realtime hub's SetStatus method. */
export const STATUS_CODE: Record<UserStatus, number> = {
  Active: 1,       // Online / auto (clears any override)
  Away: 2,
  DoNotDisturb: 3,
};

/**
 * "Quiet hours" schedule: when enabled, notification sound + browser popups are suppressed
 * during the [start, end) window (wraps past midnight, e.g. 22:00 → 08:00). Client-side only.
 */
export interface QuietHours {
  enabled: boolean;
  /** Inclusive start time, "HH:mm" (24h). */
  start: string;
  /** Exclusive end time, "HH:mm" (24h). */
  end: string;
  /**
   * Days the window applies to, as `Date.getDay()` numbers. Absent or empty means every day, so
   * settings saved before days existed keep working unchanged.
   */
  days?: number[];
}

/**
 * Notification preferences beyond presence. Client-side only (localStorage), like QuietHours.
 * - `mutedUntilMs`: epoch ms; while now < this, notifications are off ("turn off until…"). 0 = not set.
 * - `onlyWhenMentioned`: when notifications are otherwise muted, still notify for messages that @mention
 *   the current user. Turning off the mute entirely silences everything; this is the one exception.
 */
export interface NotificationPrefs {
  mutedUntilMs: number;
  onlyWhenMentioned: boolean;
}

/** Preset "turn off until" durations offered in settings. */
export type MuteDuration = '30m' | '1h' | '4h' | 'tomorrow' | 'forever';

/**
 * Per-device display preferences (screen spec 12). Stored in localStorage, never on the server:
 * a phone and a desktop want different text sizes and densities, so syncing them would be wrong.
 */
export interface DisplayPrefs {
  /** Message text size in px. The spec's 3-step 14–18px scale. */
  textSize: TextSize;
  /** Row spacing. Matters most in busy channels. */
  density: Density;
  /** How clock times read. 'auto' follows the browser locale. */
  hourCycle: HourCycle;
  /** How dates read. 'auto' follows the browser locale. */
  dateFormat: DateFormat;
  /**
   * Whether to drop animations. `null` means "follow the OS", which is the default — an explicit
   * true/false is the user overriding prefers-reduced-motion.
   */
  reduceMotion: boolean | null;
}

/** Message text size in px — the spec's 14–18 range in three steps. */
export type TextSize = 14 | 16 | 18;

/** Row spacing preset. */
export type Density = 'comfortable' | 'compact';

/** Clock style: 'auto' follows the locale, otherwise 12- or 24-hour. */
export type HourCycle = 'auto' | 'h12' | 'h23';

/** Date style: 'auto' follows the locale, otherwise an explicit ordering. */
export type DateFormat = 'auto' | 'dmy' | 'mdy' | 'ymd';

/** Defaults for a device that has never been configured. */
export const DEFAULT_DISPLAY_PREFS: DisplayPrefs = {
  textSize: 16,
  density: 'comfortable',
  hourCycle: 'auto',
  dateFormat: 'auto',
  reduceMotion: null,
};

/**
 * How a channel's notifications differ from the global default (screen spec 11.2 / 18).
 * 'default' means "use the global setting", so a channel row does not have to restate it.
 */
export type NotificationLevel = 'default' | 'all' | 'mentions' | 'nothing';

/** Days of the week quiet hours can be limited to; 0 = Sunday, matching `Date.getDay()`. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;
