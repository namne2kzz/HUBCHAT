/**
 * Timezone helpers for HUB.
 *
 * The zone itself is owned by DASHBOARD (`ui.timezone`, an IANA id) — HUB only reads it. These helpers
 * turn that id into something displayable, and format instants in it.
 */

/** Setting key as stored in DASHBOARD's `UserSetting` table. */
export const TIMEZONE_SETTING_KEY = 'ui.timezone';

/** Legacy fixed-offset values from before zones were stored as IANA ids. Mapped on read. */
const LEGACY_ZONE_IDS: Record<string, string> = {
  utc0: 'Europe/London',
  utc7: 'Asia/Ho_Chi_Minh',
  utc9: 'Asia/Tokyo',
  'utc-5': 'America/New_York',
};

/**
 * The browser's own zone id.
 * @returns An IANA id such as `"Asia/Ho_Chi_Minh"`, or `"UTC"` if the browser will not say.
 */
export function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/**
 * Normalises a stored setting value into a usable zone id.
 * @param raw The stored value: an IANA id, a legacy `utc7`-style id, or empty/null.
 * @returns The zone id to use — the browser's own when the setting is unset.
 */
export function resolveZone(raw: string | null | undefined): string {
  const value = (raw ?? '').trim();
  if (!value) return browserTimezone();
  return LEGACY_ZONE_IDS[value] ?? value;
}

/**
 * A zone's offset from UTC in minutes at a given instant (east of UTC is positive).
 * @param zone IANA zone id.
 * @param at The instant to resolve at.
 * @returns Offset in minutes, or null when the id is not recognised.
 */
export function offsetMinutesFor(zone: string, at: Date = new Date()): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hour12: false,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(at);

    const get = (type: string) => Number(parts.find(p => p.type === type)?.value);
    const hour = get('hour') % 24; // 'en-US' renders midnight as 24

    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), hour, get('minute'), get('second'));
    return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
  } catch {
    return null;
  }
}

/**
 * A human label for a zone, with its current offset.
 * @param zone IANA zone id.
 * @returns Something like `"Asia/Ho Chi Minh (UTC+07:00)"`, or the raw id if unrecognised.
 */
export function timezoneLabel(zone: string): string {
  const minutes = offsetMinutesFor(zone);
  if (minutes === null) return zone;

  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  const pad = (n: number) => `${n}`.padStart(2, '0');
  return `${zone.replace(/_/g, ' ')} (UTC${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)})`;
}

/**
 * Formats a UTC instant in a given zone.
 * @param utcIso UTC ISO string from the backend.
 * @param zone IANA zone id.
 * @returns A localised date-time string, or `''` for empty input.
 * @remarks
 * `Intl` resolves the offset for *that instant*, so daylight saving comes out right without the caller
 * knowing anything about it. Use {@link formatAllDayInZone} for whole-day values instead — those are
 * calendar dates, not instants, and must not be shifted.
 */
export function formatInstantInZone(
  utcIso: string | null | undefined,
  zone: string,
  style: TimeStyleOptions = {},
): string {
  if (!utcIso) return '';
  const d = new Date(utcIso);
  if (Number.isNaN(d.getTime())) return '';

  const opts = dateTimeOptions(style);
  try {
    return new Intl.DateTimeFormat(undefined, { timeZone: zone, ...opts }).format(d);
  } catch {
    return new Intl.DateTimeFormat(undefined, opts).format(d);
  }
}

/**
 * Builds `Intl` options from the user's clock/date choices.
 *
 * An explicit date format has to be spelled out as numeric parts, because `dateStyle` and the
 * individual `year`/`month`/`day` options cannot be combined — `Intl` throws if both are given.
 * @param style The user's chosen hour cycle and date format.
 * @returns Options for `Intl.DateTimeFormat`.
 */
export function dateTimeOptions(style: TimeStyleOptions): Intl.DateTimeFormatOptions {
  const hour12 = style.hourCycle === 'h12' ? true : style.hourCycle === 'h23' ? false : undefined;
  const time: Intl.DateTimeFormatOptions =
    hour12 === undefined ? { timeStyle: 'short' } : { hour: '2-digit', minute: '2-digit', hour12 };

  if (!style.dateFormat || style.dateFormat === 'auto') {
    // dateStyle cannot sit beside hour/minute, so spell the date out when the time is explicit.
    return hour12 === undefined
      ? { dateStyle: 'medium', ...time }
      : { year: 'numeric', month: 'short', day: 'numeric', ...time };
  }

  const numeric: Intl.DateTimeFormatOptions = { year: 'numeric', month: '2-digit', day: '2-digit' };
  return { ...numeric, ...time };
}

/**
 * Formats a whole-day value, reading it in UTC.
 * @param utcIso UTC ISO string stored at UTC midnight.
 * @returns A localised date-only string, or `''` for empty input.
 * @remarks
 * An all-day date is a date on the calendar, not an instant: "the 18th" is the 18th in every zone.
 * Converting it would move it a day either side of UTC — the bug this project already hit once.
 */
export function formatAllDayInZone(utcIso: string | null | undefined): string {
  if (!utcIso) return '';
  const d = new Date(utcIso);
  if (Number.isNaN(d.getTime())) return '';

  return new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', dateStyle: 'medium' }).format(d);
}

/** The user's clock and date preferences, as the formatters take them. */
export interface TimeStyleOptions {
  /** 'auto' (or absent) follows the locale; otherwise force 12- or 24-hour. */
  hourCycle?: 'auto' | 'h12' | 'h23';
  /** 'auto' (or absent) follows the locale; otherwise an explicit ordering. */
  dateFormat?: 'auto' | 'dmy' | 'mdy' | 'ymd';
}

/**
 * Orders the parts of a numeric date to match the user's choice.
 *
 * `Intl` has no "give me d/m/y" switch — the order comes from the locale — so the parts are
 * formatted and then reassembled.
 * @param d The date.
 * @param zone Timezone id.
 * @param format The chosen ordering.
 * @returns e.g. "24/11/2026".
 */
export function formatDateOrdered(d: Date, zone: string, format: 'dmy' | 'mdy' | 'ymd'): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(d);
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? '';
  const [y, m, day] = [get('year'), get('month'), get('day')];
  if (format === 'mdy') return `${m}/${day}/${y}`;
  if (format === 'ymd') return `${y}-${m}-${day}`;
  return `${day}/${m}/${y}`;
}
