import { CalendarEventDto } from '../models/calendar.model';
import {
  addDaysUtc, buildMonthGrid, buildWeekGrid, daysWithEvents, eventTouchesDay, fromDateInputUtc,
  HOUR_HEIGHT_PX, layoutDayEvents, minutesIntoDay, monthGridRange, relativeDayLabel,
  shiftEventSpan, snapMinutes, startOfWeek, toDateInput, toDateInputUtc, toDatetimeLocal,
  joinDateTime, toTimeInput, normaliseTimeInput
} from './calendar-date.util';

/**
 * Covers the date maths the grid depends on: week boundaries, whole-week month ranges, and multi-day
 * event overlap. These are the parts that silently show the wrong days if they drift.
 */
describe('calendar-date.util', () => {
  const event = (startsAtUtc: string, endsAtUtc: string, isAllDay = false): CalendarEventDto => ({
    id: 'e1', workspaceId: 'w1', channelId: null, ownerId: 'u1',
    title: 'Standup', notes: null, startsAtUtc, endsAtUtc, isAllDay,
    color: null, reminderMinutesBefore: null, canEdit: true,
  });

  describe('startOfWeek', () => {
    it('returns the Monday of the week for a mid-week date', () => {
      // 2026-11-21 is a Saturday; its Monday is the 16th.
      expect(startOfWeek(new Date(2026, 10, 21)).getDate()).toBe(16);
    });

    it('treats Sunday as the last day of the week, not the first', () => {
      // 2026-11-22 is a Sunday. A Sunday-first calculation would wrongly jump to the 22nd.
      expect(startOfWeek(new Date(2026, 10, 22)).getDate()).toBe(16);
    });

    it('returns the same day when given a Monday', () => {
      expect(startOfWeek(new Date(2026, 10, 16)).getDate()).toBe(16);
    });
  });

  describe('monthGridRange', () => {
    it('spans whole weeks that cover the month', () => {
      const { from, to } = monthGridRange(new Date(2026, 10, 1)); // November 2026
      expect(from.getDay()).toBe(1);  // starts on a Monday
      expect(to.getDay()).toBe(1);    // ends on a Monday (exclusive)
      expect(from <= new Date(2026, 10, 1)).toBeTrue();
      expect(to >= new Date(2026, 11, 1)).toBeTrue();
      expect((to.getTime() - from.getTime()) % (7 * 86400000)).toBe(0);
    });

    it('covers a month that both starts and ends on a Monday boundary', () => {
      // February 2027 starts on a Monday and has 28 days, so it is exactly four weeks.
      const { from, to } = monthGridRange(new Date(2027, 1, 10));
      expect(from.getDate()).toBe(1);
      expect(to >= new Date(2027, 2, 1)).toBeTrue();
    });
  });

  describe('eventTouchesDay', () => {
    it('matches the day an event starts on', () => {
      const e = event('2026-11-21T09:00:00Z', '2026-11-21T10:00:00Z');
      expect(eventTouchesDay(e, new Date(2026, 10, 21))).toBeTrue();
    });

    it('matches every day a multi-day event covers', () => {
      const e = event('2026-11-20T22:00:00Z', '2026-11-23T02:00:00Z');
      expect(eventTouchesDay(e, new Date(2026, 10, 21))).toBeTrue();
      expect(eventTouchesDay(e, new Date(2026, 10, 22))).toBeTrue();
    });

    it('does not bleed into the day after an exclusive midnight end', () => {
      const start = new Date(2026, 10, 21);
      const end   = new Date(2026, 10, 22); // exactly midnight, exclusive
      const e = event(start.toISOString(), end.toISOString(), true);
      expect(eventTouchesDay(e, new Date(2026, 10, 21))).toBeTrue();
      expect(eventTouchesDay(e, new Date(2026, 10, 22))).toBeFalse();
    });
  });

  describe('buildMonthGrid', () => {
    it('produces whole weeks and flags days outside the month', () => {
      const cells = buildMonthGrid(new Date(2026, 10, 1), []);
      expect(cells.length % 7).toBe(0);
      expect(cells.some(c => !c.inCurrentMonth)).toBeTrue();
      expect(cells.filter(c => c.inCurrentMonth).length).toBe(30); // November has 30 days
    });

    it('places an event in its own day cell', () => {
      const e = event('2026-11-21T09:00:00Z', '2026-11-21T10:00:00Z');
      const cells = buildMonthGrid(new Date(2026, 10, 1), [e]);
      const withEvent = cells.filter(c => c.events.length > 0);
      expect(withEvent.length).toBe(1);
      expect(withEvent[0].date.getDate()).toBe(21);
    });
  });

  describe('all-day date handling (UTC calendar dates)', () => {
    it('reads a date input as UTC midnight, not local midnight', () => {
      const d = fromDateInputUtc('2026-11-18')!;

      // Regression (BUG-004): local midnight serializes to the previous day east of UTC, and the
      // server then stores the wrong calendar day.
      expect(d.toISOString()).toBe('2026-11-18T00:00:00.000Z');
    });

    it('round-trips a date through UTC without drifting a day', () => {
      expect(toDateInputUtc(fromDateInputUtc('2026-11-18')!)).toBe('2026-11-18');
      expect(toDateInputUtc(fromDateInputUtc('2026-01-01')!)).toBe('2026-01-01');
      expect(toDateInputUtc(fromDateInputUtc('2026-12-31')!)).toBe('2026-12-31');
    });

    it('rejects an empty or malformed value', () => {
      expect(fromDateInputUtc('')).toBeNull();
      expect(fromDateInputUtc('   ')).toBeNull();
      expect(fromDateInputUtc('18/11/2026')).toBeNull();
      expect(fromDateInputUtc('2026-11')).toBeNull();
    });

    it('shifts whole UTC days without moving the time of day', () => {
      const start = fromDateInputUtc('2026-11-18')!;

      // The exclusive end the API expects for a single all-day date.
      expect(addDaysUtc(start, 1).toISOString()).toBe('2026-11-19T00:00:00.000Z');
      // And the inclusive last day the dialog shows when editing.
      expect(addDaysUtc(addDaysUtc(start, 1), -1).toISOString()).toBe('2026-11-18T00:00:00.000Z');
    });

    it('stays on midnight across a month and year boundary', () => {
      expect(addDaysUtc(fromDateInputUtc('2026-11-30')!, 1).toISOString()).toBe('2026-12-01T00:00:00.000Z');
      expect(addDaysUtc(fromDateInputUtc('2026-12-31')!, 1).toISOString()).toBe('2027-01-01T00:00:00.000Z');
    });
  });

  describe('buildWeekGrid', () => {
    it('returns seven Monday-first cells', () => {
      const cells = buildWeekGrid(new Date(2026, 10, 21), []);
      expect(cells.length).toBe(7);
      expect(cells[0].date.getDay()).toBe(1);
      expect(cells[0].date.getDate()).toBe(16);
      expect(cells[6].date.getDate()).toBe(22);
    });
  });

  /**
   * The week grid's geometry. A wrong lane count draws two meetings on top of each other and the
   * later one becomes unclickable; a wrong clamp makes an overnight event spill past its column.
   */
  describe('layoutDayEvents', () => {
    const day = new Date(2026, 10, 24);                      // local midnight
    /** An event at local hours on `day`, so the maths is readable in the test. */
    const at = (startHour: number, endHour: number, id = 'e') => ({
      ...event(
        new Date(2026, 10, 24, startHour).toISOString(),
        new Date(2026, 10, 24, endHour).toISOString(),
      ),
      id,
    });

    it('places a single event at its hour offset with a proportional height', () => {
      const [box] = layoutDayEvents([at(9, 10)], day);
      expect(box.top).toBe(9 * HOUR_HEIGHT_PX);
      expect(box.height).toBe(HOUR_HEIGHT_PX);
      expect(box.lanes).toBe(1);
    });

    it('gives overlapping events separate lanes', () => {
      const boxes = layoutDayEvents([at(9, 11, 'a'), at(10, 12, 'b')], day);
      expect(boxes.map(b => b.lane).sort()).toEqual([0, 1]);
      expect(boxes.every(b => b.lanes === 2)).toBeTrue();
    });

    it('reuses a lane once the earlier event has ended', () => {
      // 09-10 and 10-11 do not overlap, so both belong in lane 0 and the column stays full width.
      const boxes = layoutDayEvents([at(9, 10, 'a'), at(10, 11, 'b')], day);
      expect(boxes.every(b => b.lane === 0)).toBeTrue();
      expect(boxes.every(b => b.lanes === 1)).toBeTrue();
    });

    it('keeps a third concurrent event in its own lane', () => {
      const boxes = layoutDayEvents([at(9, 12, 'a'), at(9, 12, 'b'), at(9, 12, 'c')], day);
      expect(boxes.map(b => b.lane).sort()).toEqual([0, 1, 2]);
      expect(boxes.every(b => b.lanes === 3)).toBeTrue();
    });

    it('leaves all-day events out — they render in their own strip', () => {
      const allDay = { ...event('2026-11-24T00:00:00Z', '2026-11-25T00:00:00Z', true), id: 'ad' };
      expect(layoutDayEvents([allDay], day)).toEqual([]);
    });

    it('clamps an event that started yesterday to the top of this column', () => {
      const overnight = {
        ...event(new Date(2026, 10, 23, 22).toISOString(), new Date(2026, 10, 24, 2).toISOString()),
        id: 'on',
      };
      const [box] = layoutDayEvents([overnight], day);
      expect(box.top).toBe(0);
      expect(box.height).toBe(2 * HOUR_HEIGHT_PX);
    });

    it('gives a zero-length event a hittable height', () => {
      const [box] = layoutDayEvents([at(9, 9)], day);
      expect(box.height).toBeGreaterThan(0);
    });
  });

  describe('minutesIntoDay', () => {
    const day = new Date(2026, 10, 24);

    it('measures from local midnight', () => {
      expect(minutesIntoDay(new Date(2026, 10, 24, 9, 30), day)).toBe(570);
    });

    it('clamps a later day to the end of this one', () => {
      expect(minutesIntoDay(new Date(2026, 10, 25, 3), day)).toBe(1440);
    });

    it('clamps an earlier day to zero', () => {
      expect(minutesIntoDay(new Date(2026, 10, 23, 22), day)).toBe(0);
    });
  });

  describe('snapMinutes', () => {
    it('rounds to the nearest quarter hour', () => {
      expect(snapMinutes(7)).toBe(0);
      expect(snapMinutes(8)).toBe(15);
      expect(snapMinutes(37)).toBe(30);
    });

    it('snaps negative drags symmetrically, so dragging up behaves like dragging down', () => {
      expect(snapMinutes(-8)).toBe(-15);
    });
  });

  describe('shiftEventSpan', () => {
    it('moves both ends and keeps the duration', () => {
      const e = event('2026-11-24T09:00:00Z', '2026-11-24T10:00:00Z');
      const moved = shiftEventSpan(e, 30, 0);
      expect(moved.startsAtUtc).toBe('2026-11-24T09:30:00.000Z');
      expect(moved.endsAtUtc).toBe('2026-11-24T10:30:00.000Z');
    });

    it('moves whole days too, for a drag across columns', () => {
      const e = event('2026-11-24T09:00:00Z', '2026-11-24T10:00:00Z');
      expect(shiftEventSpan(e, 0, 2).startsAtUtc).toBe('2026-11-26T09:00:00.000Z');
    });
  });

  describe('daysWithEvents', () => {
    it('marks every day a multi-day event covers', () => {
      const e = event(new Date(2026, 10, 24, 9).toISOString(), new Date(2026, 10, 26, 10).toISOString());
      const keys = daysWithEvents([e]);
      expect(keys.has('2026-10-24')).toBeTrue();
      expect(keys.has('2026-10-25')).toBeTrue();
      expect(keys.has('2026-10-26')).toBeTrue();
    });

    it('does not mark the day after an event that ends at midnight', () => {
      const e = event(new Date(2026, 10, 24, 9).toISOString(), new Date(2026, 10, 25).toISOString());
      expect(daysWithEvents([e]).has('2026-10-25')).toBeFalse();
    });
  });
});

/**
 * The sidebar's Upcoming list leans on this label. Saying "Tomorrow" about something three days
 * out, or "Today" about yesterday, is worse than printing the plain date.
 */
describe('relativeDayLabel', () => {
  const now = new Date(2026, 10, 24, 10, 0);   // Tue 24 Nov 2026, 10:00 local

  it('calls the same calendar day Today, whatever the clock says', () => {
    expect(relativeDayLabel(new Date(2026, 10, 24, 23, 30), now)).toBe('Today');
    expect(relativeDayLabel(new Date(2026, 10, 24, 0, 1), now)).toBe('Today');
  });

  it('calls the next calendar day Tomorrow, even when it is under an hour away', () => {
    expect(relativeDayLabel(new Date(2026, 10, 25, 0, 30), now)).toBe('Tomorrow');
  });

  it('falls back to a dated label once relative wording stops helping', () => {
    const label = relativeDayLabel(new Date(2026, 11, 1, 9, 0), now);
    expect(label).not.toBe('Tomorrow');
    expect(label).toContain('Dec');
  });

  it('does not call a past day Today or Tomorrow', () => {
    expect(relativeDayLabel(new Date(2026, 10, 23, 9, 0), now)).not.toBe('Today');
    expect(relativeDayLabel(new Date(2026, 10, 23, 9, 0), now)).not.toBe('Tomorrow');
  });
});

/**
 * These two back the split date/time controls in the event dialog (spec page 9, note 2). A mistake
 * here silently moves an event rather than failing, so each half is pinned down.
 */
describe('toTimeInput', () => {
  it('formats as 24-hour HH:mm, which is what a time input takes', () => {
    expect(toTimeInput(new Date(2026, 10, 21, 22, 51))).toBe('22:51');
  });

  it('pads both halves', () => {
    expect(toTimeInput(new Date(2026, 10, 21, 9, 5))).toBe('09:05');
  });

  it('writes midnight as 00:00, not 24:00', () => {
    expect(toTimeInput(new Date(2026, 10, 21, 0, 0))).toBe('00:00');
  });
});

describe('joinDateTime', () => {
  it('rebuilds the datetime-local value the rest of the dialog works in', () => {
    expect(joinDateTime('2026-11-21', '22:51')).toBe('2026-11-21T22:51');
  });

  it('returns empty when either half is missing, rather than a half-formed value', () => {
    expect(joinDateTime('', '22:51')).toBe('');
    expect(joinDateTime('2026-11-21', '')).toBe('');
  });

  it('round-trips with the formatters it is paired with', () => {
    const d = new Date(2026, 10, 21, 22, 51);
    expect(joinDateTime(toDateInput(d), toTimeInput(d))).toBe(toDatetimeLocal(d));
  });
});

/**
 * This runs on every blur of a time field. Getting it wrong moves an appointment silently,
 * which is worse than rejecting the input outright.
 */
describe('normaliseTimeInput', () => {
  it('reads a bare hour as the top of that hour', () => {
    expect(normaliseTimeInput('9')).toBe('09:00');
    expect(normaliseTimeInput('14')).toBe('14:00');
  });

  it('reads three digits as h:mm', () => {
    expect(normaliseTimeInput('930')).toBe('09:30');
  });

  it('reads four digits as hh:mm', () => {
    expect(normaliseTimeInput('1430')).toBe('14:30');
  });

  it('keeps an already valid value unchanged', () => {
    expect(normaliseTimeInput('14:00')).toBe('14:00');
    expect(normaliseTimeInput('00:00')).toBe('00:00');
    expect(normaliseTimeInput('23:59')).toBe('23:59');
  });

  it('pads a single-digit minute', () => {
    expect(normaliseTimeInput('9:5')).toBe('09:05');
  });

  it('rejects an impossible time rather than clamping it', () => {
    // Clamping 25:00 to 23:00 would move the event somewhere the user never asked for.
    expect(normaliseTimeInput('25:00')).toBe('');
    expect(normaliseTimeInput('12:75')).toBe('');
  });

  it('returns empty for input with no digits', () => {
    expect(normaliseTimeInput('')).toBe('');
    expect(normaliseTimeInput('abc')).toBe('');
  });
});
