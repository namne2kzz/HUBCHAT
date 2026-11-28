/** Mirrors HUB.Calendar.Application.Events.DTOs.CalendarEventDto (camelCased). */
export interface CalendarEventDto {
  id: string;
  workspaceId: string;
  channelId: string | null;
  ownerId: string;
  title: string;
  notes: string | null;
  /** ISO-8601 UTC instant. */
  startsAtUtc: string;
  /** ISO-8601 UTC instant. */
  endsAtUtc: string;
  isAllDay: boolean;
  color: string | null;
  reminderMinutesBefore: number | null;
  /** True when the signed-in user owns the event and may edit or delete it. */
  canEdit: boolean;
}

/** Body for POST /calendar/events. */
export interface CreateCalendarEventRequest {
  workspaceId: string;
  channelId: string | null;
  title: string;
  notes: string | null;
  startsAtUtc: string;
  endsAtUtc: string;
  isAllDay: boolean;
  color: string | null;
  reminderMinutesBefore: number | null;
}

/** Body for PUT /calendar/events/{id} — same fields minus the ones that cannot change. */
export type UpdateCalendarEventRequest = Omit<CreateCalendarEventRequest, 'workspaceId' | 'channelId'>;

/** Which grid the calendar page is showing. */
export type CalendarViewMode = 'month' | 'week' | 'day';

/** One cell of the month grid. */
export interface CalendarDay {
  /** Local midnight of the day this cell represents. */
  date: Date;
  /** False for the leading/trailing days borrowed from the adjacent months. */
  inCurrentMonth: boolean;
  isToday: boolean;
  events: CalendarEventDto[];
}

/** Reminder lead times offered in the event dialog. */
export const REMINDER_OPTIONS: readonly { value: number | null; label: string }[] = [
  { value: null,  label: 'No reminder' },
  { value: 0,     label: 'At start time' },
  { value: 5,     label: '5 minutes before' },
  { value: 15,    label: '15 minutes before' },
  { value: 30,    label: '30 minutes before' },
  { value: 60,    label: '1 hour before' },
  { value: 1440,  label: '1 day before' },
] as const;

/** Colour tokens an event may use; the value is stored, the CSS maps it to a swatch. */
export const EVENT_COLORS = ['blue', 'green', 'amber', 'red', 'purple', 'slate'] as const;

/** A colour token from {@link EVENT_COLORS}. */
export type EventColor = typeof EVENT_COLORS[number];

/** Human label for each colour token — the radio group needs a name, not just a swatch. */
export const EVENT_COLOR_LABELS: Readonly<Record<EventColor, string>> = {
  blue:   'Blue',
  green:  'Green',
  amber:  'Amber',
  red:    'Red',
  purple: 'Purple',
  slate:  'Slate',
};

/**
 * One event positioned in a day column of the week/day grid.
 *
 * `top`/`height` are pixels from the top of the 24-hour column; `lane`/`lanes` place events that
 * overlap in time side by side instead of on top of each other.
 */
export interface PositionedEvent {
  event: CalendarEventDto;
  /** Pixels from the top of the column. */
  top: number;
  /** Height in pixels; never smaller than a legible minimum. */
  height: number;
  /** Zero-based column this event sits in among its overlapping group. */
  lane: number;
  /** How many columns the overlapping group needs. */
  lanes: number;
}

/** One hour row of the week/day grid. */
export interface HourSlot {
  /** Hour of the day, 0–23. */
  hour: number;
  /** Label shown in the gutter, e.g. "09:00". */
  label: string;
}

/** A pending drag of an event block to a new time. */
export interface EventDrag {
  /** The event being moved. */
  event: CalendarEventDto;
  /** Minutes the pointer has moved the block, already snapped. */
  offsetMinutes: number;
  /** Day column index the pointer is currently over, relative to the drag's start. */
  dayOffset: number;
}

/**
 * One row of the sidebar's CALENDARS list.
 *
 * The backend has no "calendar" concept — an event carries a {@link CalendarEventDto.color} and an
 * optional channel, nothing more. These rows therefore group events by what the data really says,
 * so toggling one hides exactly the events it names.
 */
export interface CalendarSource {
  /** Stable key, used as the visibility map's key. */
  id: CalendarSourceId;
  /** Row label. */
  label: string;
  /** Colour token for the row's dot, from {@link EVENT_COLORS}. */
  color: EventColor;
}

/**
 * Which group an event belongs to.
 * - `mine`: personal events, i.e. no channel.
 * - `channel`: events attached to a channel, which everyone in it sees.
 */
export type CalendarSourceId = 'mine' | 'channel';

/** The groups offered in the sidebar, in display order. */
export const CALENDAR_SOURCES: readonly CalendarSource[] = [
  { id: 'mine',    label: 'My events', color: 'blue' },
  { id: 'channel', label: 'Channel events', color: 'green' },
] as const;

/**
 * The group an event belongs to.
 * @param e The event.
 * @returns Its group id.
 */
export function calendarSourceOf(e: CalendarEventDto): CalendarSourceId {
  return e.channelId ? 'channel' : 'mine';
}
