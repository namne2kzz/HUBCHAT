import { MessageDto } from '../models/message.model';

/** One link shared in a channel, with the message it came from. */
export interface SharedLink {
  /** The absolute URL as written. */
  url: string;
  /** Host without "www.", for the row's title line. */
  host: string;
  /** Message the link was posted in — clicking the row jumps there. */
  messageId: string;
  authorId: string;
  createdAt: string;
}

/**
 * Matches bare http(s) URLs. Trailing punctuation is trimmed afterwards rather than excluded here,
 * because a URL may legitimately end in `)` or `.` when it is part of the path.
 */
const URL_RE = /https?:\/\/[^\s<>"']+/gi;

/** Characters that are almost always sentence punctuation rather than part of the URL. */
const TRAILING = /[.,;:!?)\]}>"']+$/;

/**
 * Pulls the links out of a channel's messages, newest first and de-duplicated by URL.
 *
 * Links are not stored server-side — they are just text in a message body — so the Links tab reads
 * them back out of the loaded messages rather than from an endpoint.
 *
 * @param messages Messages to scan; deleted ones are skipped.
 * @returns Unique links, newest first.
 */
export function extractSharedLinks(messages: MessageDto[]): SharedLink[] {
  const seen = new Set<string>();
  const out: SharedLink[] = [];

  // Newest first, so the copy kept for a repeated link is the most recent one.
  const ordered = [...messages].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );

  for (const m of ordered) {
    if (m.isDeleted || !m.body) continue;
    for (const raw of m.body.match(URL_RE) ?? []) {
      const url = raw.replace(TRAILING, '');
      if (!url || seen.has(url)) continue;

      let host: string;
      try {
        host = new URL(url).hostname.replace(/^www\./, '');
      } catch {
        continue; // not a URL the browser accepts — skip rather than show a broken row
      }

      seen.add(url);
      out.push({ url, host, messageId: m.id, authorId: m.authorId, createdAt: m.createdAt });
    }
  }
  return out;
}
