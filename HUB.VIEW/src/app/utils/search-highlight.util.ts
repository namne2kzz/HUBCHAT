/** One run of a search result's text, flagged as matched or not. */
export interface HighlightSegment {
  /** The text of this run. */
  text: string;
  /** True when this run matched a search term and should be emphasised. */
  match: boolean;
}

/** Longest snippet shown for a result before it is trimmed around the first match. */
const SNIPPET_LENGTH = 140;

/**
 * Splits a message body into matched and unmatched runs for a search result.
 *
 * Returns segments rather than HTML so the template can render them with `@for` — nothing is ever
 * passed to `innerHTML`, so a message body containing markup cannot inject anything.
 *
 * @param body The message text.
 * @param term The raw search term; whitespace-separated words are matched independently.
 * @returns Runs in document order. A blank term yields one unmatched run.
 */
export function highlightSegments(body: string, term: string): HighlightSegment[] {
  const words = term.trim().toLowerCase().split(/\s+/).filter(w => w.length > 0);
  if (words.length === 0 || body.length === 0) return [{ text: body, match: false }];

  const haystack = body.toLowerCase();

  // Collect every occurrence of every word, then merge overlaps, so "re release" does not produce
  // nested or duplicated ranges over the same characters.
  const ranges: { start: number; end: number }[] = [];
  for (const word of words) {
    let from = 0;
    for (;;) {
      const at = haystack.indexOf(word, from);
      if (at === -1) break;
      ranges.push({ start: at, end: at + word.length });
      from = at + word.length;
    }
  }
  if (ranges.length === 0) return [{ text: body, match: false }];

  ranges.sort((a, b) => a.start - b.start);
  const merged: { start: number; end: number }[] = [];
  for (const r of ranges) {
    const last = merged.at(-1);
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
    else merged.push({ ...r });
  }

  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const r of merged) {
    if (r.start > cursor) segments.push({ text: body.slice(cursor, r.start), match: false });
    segments.push({ text: body.slice(r.start, r.end), match: true });
    cursor = r.end;
  }
  if (cursor < body.length) segments.push({ text: body.slice(cursor), match: false });
  return segments;
}

/**
 * Trims a body to a snippet around its first match, so a long message does not fill the sidebar.
 *
 * @param body The message text.
 * @param term The search term.
 * @returns The snippet, with an ellipsis where text was cut. Short bodies are returned unchanged.
 */
export function snippetAround(body: string, term: string): string {
  if (body.length <= SNIPPET_LENGTH) return body;

  const words = term.trim().toLowerCase().split(/\s+/).filter(w => w.length > 0);
  const at = words.length > 0 ? body.toLowerCase().indexOf(words[0]) : -1;
  // No match (or a match near the start): the opening of the message is the useful part anyway.
  if (at <= 0) return body.slice(0, SNIPPET_LENGTH).trimEnd() + '…';

  // Keep a little context before the match so the hit is not flush against the left edge.
  const start = Math.max(0, at - 30);
  const end = Math.min(body.length, start + SNIPPET_LENGTH);
  return (start > 0 ? '…' : '') + body.slice(start, end).trim() + (end < body.length ? '…' : '');
}
