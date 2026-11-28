/**
 * Matches a trailing " starts at 2026-11-22 05:50 UTC" that older reminder rows carry inside
 * their preview text.
 *
 * The server stopped baking the time into `preview` once `occursAtUtc` existed — it is sent as an
 * instant so the client can render it in the viewer's own zone — but rows created before that
 * change still have the UTC string in them, and would otherwise show the time twice, once in a
 * zone the reader has to convert in their head.
 */
const BAKED_UTC = /\s*[-–·]?\s*starts? at\s+\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?\s*(UTC|Z)\s*$/i;

/**
 * Strips a baked-in UTC timestamp from a reminder's preview.
 * @param preview The stored preview text.
 * @returns The preview with any trailing UTC time removed.
 */
export function stripBakedUtc(preview: string): string {
  return preview.replace(BAKED_UTC, '').trim();
}
