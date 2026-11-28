import { CalendarDay, CalendarEventDto, HourSlot, PositionedEvent } from '../models/calendar.model';

/** Monday-first day-of-week labels, matching the grid's column order. */
export const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

/** Local midnight of the given date. @param d Any date. @returns A new Date at 00:00 local. */
export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** @param d Any date. @returns Local midnight of the following day. */
export function startOfNextDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
}

/**
 * Monday of the week containing the given date.
 * @param d Any date.
 * @returns Local midnight of that Monday.
 */
export function startOfWeek(d: Date): Date {
  const date = startOfDay(d);
  // getDay() is Sunday-first (0=Sun); shift so Monday is the first column.
  const shift = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - shift);
  return date;
}

/** @param d Any date. @returns Local midnight of the first of that month. */
export function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

/** @param d Any date. @returns Local midnight of the first of the next month. */
export function startOfNextMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth() + 1, 1);
}

/** @param a First date. @param b Second date. @returns True when both fall on the same local day. */
export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/**
 * The grid range a month view needs: the Monday on or before the 1st, through the Monday after the last
 * day. Always whole weeks, so the grid has no ragged edges.
 * @param month Any date inside the month.
 * @returns Inclusive start and exclusive end of the range to fetch.
 */
export function monthGridRange(month: Date): { from: Date; to: Date } {
  const from = startOfWeek(startOfMonth(month));
  // Walk whole weeks from the grid's first Monday until the month is fully covered. Stepping by week
  // keeps the grid rectangular whatever weekday the month starts or ends on, which a fixed 5- or
  // 6-week guess does not.
  const monthEnd = startOfNextMonth(month);
  let to = from;
  while (to < monthEnd) to = addDays(to, 7);
  return { from, to };
}

/** @param d Base date. @param days Days to add (may be negative). @returns A new shifted Date. */
export function addDays(d: Date, days: number): Date {
  const copy = new Date(d);
  copy.setDate(copy.getDate() + days);
  return copy;
}

/**
 * Shifts a UTC instant by whole days without touching its UTC clock time.
 * @param d Base instant.
 * @param days Days to add (may be negative).
 * @returns A new instant, the same UTC time-of-day on the shifted date.
 * @remarks
 * For all-day spans, which are UTC midnights. {@link addDays} walks the *local* calendar, so across a
 * DST change it would move the UTC time of day and the midnight would drift off the date boundary.
 */
export function addDaysUtc(d: Date, days: number): Date {
  const copy = new Date(d);
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
}

/**
 * True when an event's span touches a given local day.
 * @param e The event.
 * @param day Local midnight of the day.
 * @returns True when the event overlaps that day.
 * @remarks
 * Overlap, not "starts on": a multi-day event must appear on every day it covers. The end is exclusive,
 * so an event ending at exactly midnight does not bleed into the next cell.
 */
export function eventTouchesDay(e: CalendarEventDto, day: Date): boolean {
  const start = new Date(e.startsAtUtc).getTime();
  const end   = new Date(e.endsAtUtc).getTime();

  // An all-day event is stored on UTC day boundaries, so it has to be compared against the UTC window
  // of this cell's date. Using the local window instead lets the exclusive UTC end (midnight) fall
  // inside the next local day and paints one cell too many east of UTC.
  if (e.isAllDay) {
    const dayStartUtc = Date.UTC(day.getFullYear(), day.getMonth(), day.getDate());
    const dayEndUtc   = dayStartUtc + 86_400_000;
    return start < dayEndUtc && end > dayStartUtc;
  }

  // A timed event is a real instant: the viewer's own day boundaries are the right ones.
  const dayStart = day.getTime();
  const dayEnd   = startOfNextDay(day).getTime();
  return start < dayEnd && end > dayStart;
}

/**
 * Builds the month grid: whole weeks of cells, each carrying the events that touch it.
 * @param month Any date inside the month to render.
 * @param events Events already fetched for the grid's range.
 * @returns One {@link CalendarDay} per cell, in display order.
 */
export function buildMonthGrid(month: Date, events: CalendarEventDto[]): CalendarDay[] {
  const { from, to } = monthGridRange(month);
  const today = new Date();
  const cells: CalendarDay[] = [];

  for (let d = new Date(from); d < to; d = addDays(d, 1)) {
    const date = new Date(d);
    cells.push({
      date,
      inCurrentMonth: date.getMonth() === month.getMonth(),
      isToday: isSameDay(date, today),
      events: events
        .filter(e => eventTouchesDay(e, date))
        .sort(byStartThenAllDay),
    });
  }
  return cells;
}

/**
 * Builds the seven cells of a week view.
 * @param anchor Any date inside the week to render.
 * @param events Events already fetched for the week's range.
 * @returns One {@link CalendarDay} per weekday, Monday first.
 */
export function buildWeekGrid(anchor: Date, events: CalendarEventDto[]): CalendarDay[] {
  const from = startOfWeek(anchor);
  const today = new Date();
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(from, i);
    return {
      date,
      inCurrentMonth: true, // a week view has no "other month" dimming
      isToday: isSameDay(date, today),
      events: events.filter(e => eventTouchesDay(e, date)).sort(byStartThenAllDay),
    };
  });
}

/** Sorts all-day events first, then by start time — how a day's list reads most naturally. */
function byStartThenAllDay(a: CalendarEventDto, b: CalendarEventDto): number {
  if (a.isAllDay !== b.isAllDay) return a.isAllDay ? -1 : 1;
  return new Date(a.startsAtUtc).getTime() - new Date(b.startsAtUtc).getTime();
}

/**
 * Formats a date for a `datetime-local` input, which needs local time with no zone suffix.
 * @param d The date.
 * @returns A `YYYY-MM-DDTHH:mm` string in local time.
 */
export function toDatetimeLocal(d: Date): string {
  const pad = (n: number) => `${n}`.padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Formats a date for a `date` input.
 * @param d The date.
 * @returns A `YYYY-MM-DD` string in local time.
 */
export function toDateInput(d: Date): string {
  const pad = (n: number) => `${n}`.padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Formats a date for a `time` input.
 * @param d The date.
 * @returns A `HH:mm` string in local time, 24-hour.
 */
export function toTimeInput(d: Date): string {
  const pad = (n: number) => `${n}`.padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Joins a `date` and a `time` input value back into one `datetime-local` value.
 * @param date A `YYYY-MM-DD` value.
 * @param time A `HH:mm` value.
 * @returns A `YYYY-MM-DDTHH:mm` string, or '' when either half is missing.
 * @remarks
 * The spec splits the two controls (page 9, note 2) because `11/21/2026 10:51 PM` in one box is hard to
 * read, but the rest of the dialog still works in `datetime-local` strings — same zone, so comparing
 * them as strings is comparing them as times.
 */
export function joinDateTime(date: string, time: string): string {
  return date && time ? `${date}T${time}` : '';
}

/**
 * Reads a `YYYY-MM-DD` input value as UTC midnight of that calendar date.
 * @param value A `date` input's value.
 * @returns That date at 00:00 UTC, or null when the value is empty or unparseable.
 * @remarks
 * An all-day date is a date on the calendar, not an instant, so it must not be shifted by the viewer's
 * zone. `new Date('2026-11-18T00:00')` would give *local* midnight — east of UTC that serializes to the
 * previous day (Nov 17 17:00Z at UTC+7) and the server then stores the wrong day.
 */
export function fromDateInputUtc(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const [, y, m, d] = match;
  return new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
}

/**
 * Formats a UTC instant as a `date` input value, reading it in UTC.
 * @param d A UTC midnight instant, as stored for an all-day event.
 * @returns A `YYYY-MM-DD` string taken from the UTC calendar date.
 * @remarks
 * The counterpart to {@link fromDateInputUtc}: reading an all-day instant with local getters would show
 * the previous day west of UTC. Timed events use {@link toDatetimeLocal} instead, since those really are
 * instants and should display in the viewer's zone.
 */
export function toDateInputUtc(d: Date): string {
  const pad = (n: number) => `${n}`.padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Height of one hour row in the week/day grid, in pixels (screen spec page 8, note 1). */
export const HOUR_HEIGHT_PX = 52;

/** Drag/resize granularity in minutes (screen spec page 8, note 6). */
export const SNAP_MINUTES = 15;

/** The 24 hour rows of a day column, with their gutter labels. */
export const HOUR_SLOTS: readonly HourSlot[] = Array.from({ length: 24 }, (_, hour) => ({
  hour,
  label: `${`${hour}`.padStart(2, '0')}:00`,
}));

/**
 * Minutes from local midnight to an instant, clamped to the day it is being drawn in.
 * @param instant The instant.
 * @param day Local midnight of the column's day.
 * @returns Minutes from that midnight, 0..1440.
 * @remarks
 * Clamping is what lets a multi-day or overnight event draw correctly in each column it touches:
 * the part before this day starts at 0, the part after it ends at 1440.
 */
export function minutesIntoDay(instant: Date, day: Date): number {
  const minutes = (instant.getTime() - day.getTime()) / 60_000;
  return Math.max(0, Math.min(1440, minutes));
}

/**
 * Rounds a minute offset to the drag grid.
 * @param minutes Raw minutes.
 * @returns The nearest multiple of {@link SNAP_MINUTES}.
 */
export function snapMinutes(minutes: number): number {
  return Math.round(minutes / SNAP_MINUTES) * SNAP_MINUTES;
}

/**
 * Lays out one day's timed events into non-overlapping columns.
 *
 * @param events The day's events; all-day ones are ignored (they render in their own strip).
 * @param day Local midnight of the day being laid out.
 * @returns Each event with its pixel box and its lane within the overlapping group.
 * @remarks
 * Events are swept in start order and grouped while they keep overlapping. Within a group each event
 * takes the first lane whose previous occupant has already ended, which is what stops two meetings at
 * the same hour from being drawn on top of each other.
 */
export function layoutDayEvents(events: CalendarEventDto[], day: Date): PositionedEvent[] {
  const timed = events
    .filter(e => !e.isAllDay)
    .map(e => {
      const start = minutesIntoDay(new Date(e.startsAtUtc), day);
      const end   = minutesIntoDay(new Date(e.endsAtUtc), day);
      // A zero-length event still needs a box you can hit, so give it a floor of one snap step.
      return { event: e, start, end: Math.max(end, start + SNAP_MINUTES) };
    })
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const out: PositionedEvent[] = [];
  let group: typeof timed = [];
  let groupEnd = -1;

  /** Assigns lanes within one overlapping group and emits its positioned events. */
  const flush = () => {
    if (group.length === 0) return;
    // laneEnds[i] is the end minute of the last event placed in lane i.
    const laneEnds: number[] = [];
    const placed = group.map(item => {
      let lane = laneEnds.findIndex(end => end <= item.start);
      if (lane === -1) { lane = laneEnds.length; laneEnds.push(item.end); }
      else laneEnds[lane] = item.end;
      return { item, lane };
    });

    for (const { item, lane } of placed) {
      out.push({
        event: item.event,
        top: (item.start / 60) * HOUR_HEIGHT_PX,
        height: ((item.end - item.start) / 60) * HOUR_HEIGHT_PX,
        lane,
        lanes: laneEnds.length,
      });
    }
    group = [];
    groupEnd = -1;
  };

  for (const item of timed) {
    // A gap with nothing running means the previous group is closed and lanes can reset.
    if (group.length > 0 && item.start >= groupEnd) flush();
    group.push(item);
    groupEnd = Math.max(groupEnd, item.end);
  }
  flush();

  return out;
}

/**
 * Shifts an event's span by whole minutes and days, for a drag.
 * @param e The event being moved.
 * @param minutes Minutes to add to both ends (already snapped).
 * @param days Whole days to add to both ends.
 * @returns The new UTC start and end, keeping the event's duration.
 */
export function shiftEventSpan(
  e: CalendarEventDto,
  minutes: number,
  days: number,
): { startsAtUtc: string; endsAtUtc: string } {
  const delta = minutes * 60_000 + days * 86_400_000;
  return {
    startsAtUtc: new Date(new Date(e.startsAtUtc).getTime() + delta).toISOString(),
    endsAtUtc:   new Date(new Date(e.endsAtUtc).getTime() + delta).toISOString(),
  };
}

/**
 * The days of a month that have at least one event — the mini-month's dots.
 * @param events Events loaded for the visible range.
 * @returns A set of `YYYY-M-D` local date keys.
 */
export function daysWithEvents(events: CalendarEventDto[]): Set<string> {
  const keys = new Set<string>();
  for (const e of events) {
    // Walk the span day by day so a multi-day event dots every day it covers, not just its first.
    const end = new Date(e.endsAtUtc);
    for (let d = startOfDay(new Date(e.startsAtUtc)); d < end; d = addDays(d, 1)) {
      keys.add(dayKey(d));
      // An exclusive end at midnight must not dot the following day.
      if (startOfNextDay(d).getTime() >= end.getTime()) break;
    }
  }
  return keys;
}

/** @param d Any date. @returns A stable `YYYY-M-D` key for that local day. */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/**
 * Builds the six-week cell list for the mini-month picker.
 * @param month Any date inside the month.
 * @returns Local midnights, Monday first, covering whole weeks.
 */
export function miniMonthDays(month: Date): Date[] {
  const { from, to } = monthGridRange(month);
  const out: Date[] = [];
  for (let d = new Date(from); d < to; d = addDays(d, 1)) out.push(new Date(d));
  return out;
}

/**
 * Day label for an upcoming event, relative where that reads better than a date
 * (screen spec page 7, note 2: "Tomorrow · 14:00 – 15:00", "Tue, Dec 1 · 09:00").
 *
 * Relative only for today and tomorrow: past that, "in 5 days" makes the reader do the arithmetic
 * a date would have saved them.
 *
 * @param start The event's start, already in the viewer's zone.
 * @param now The moment to compare against; injectable so the behaviour is testable.
 * @returns "Today", "Tomorrow", or a short weekday-and-date label.
 */
export function relativeDayLabel(start: Date, now: Date = new Date()): string {
  const days = Math.round(
    (startOfDay(start).getTime() - startOfDay(now).getTime()) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return start.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

/**
 * Accepts the shorthand people type into a time field and returns a strict `HH:mm`.
 *
 * A native `input[type=time]` would do this, but it renders 12-hour on a US locale and ignores
 * the `lang` attribute, which put "02:00 PM" in a dialog where every other clock reads 24-hour.
 *
 * @param raw Whatever is in the field: "9", "930", "9:5", "21:7", "14:00".
 * @returns A valid `HH:mm`, or '' when the input cannot be read as a time.
 */
export function normaliseTimeInput(raw: string): string {
  const text = raw ?? '';
  const digits = text.replace(/\D/g, '');
  if (!digits) return '';

  let h: number;
  let m: number;
  // A colon says where the hour ends, so "9:5" is 09:05 — stripping it first read "95" as an hour.
  const split = /^\s*(\d{1,2})\s*:\s*(\d{1,2})\s*$/.exec(text);
  if (split) {
    h = Number(split[1]);
    m = Number(split[2]);
  } else if (digits.length <= 2) {  // "9" → 09:00
    h = Number(digits);
    m = 0;
  } else if (digits.length === 3) { // "930" → 09:30
    h = Number(digits.slice(0, 1));
    m = Number(digits.slice(1));
  } else {                          // "1430" → 14:30; extra digits are ignored
    h = Number(digits.slice(0, 2));
    m = Number(digits.slice(2, 4));
  }

  if (h > 23 || m > 59) return '';
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
