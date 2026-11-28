import {
  ChangeDetectionStrategy, Component, computed, inject, signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { CalendarService } from '../../services/calendar.service';
import { DisplayTimezoneService } from '../../services/display-timezone.service';
import {
  CALENDAR_SOURCES, CalendarEventDto, CalendarSourceId,
} from '../../models/calendar.model';
import {
  WEEKDAY_LABELS, dayKey, daysWithEvents, isSameDay, miniMonthDays, relativeDayLabel,
  startOfMonth,
} from '../../utils/calendar-date.util';

/**
 * The calendar's side panel (screen spec page 7): mini-month, Upcoming, and the CALENDARS
 * visibility list.
 *
 * It lives in the shell's left sub-sidebar while the grid is a separate routed page, so it reaches
 * the grid through {@link CalendarService} rather than through inputs and outputs.
 */
@Component({
  selector: 'app-calendar-side-panel',
  standalone: true,
  imports: [DatePipe],
  templateUrl: './calendar-side-panel.component.html',
  styleUrl: './calendar-side-panel.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CalendarSidePanelComponent {
  private readonly calendar = inject(CalendarService);

  /** The viewer's display timezone, named at the foot of the panel so times are never ambiguous. */
  protected readonly tz = inject(DisplayTimezoneService);

  /** Weekday initials across the top of the mini-month. */
  protected readonly weekdays = WEEKDAY_LABELS;

  /** The groups offered in the CALENDARS list. */
  protected readonly sources = CALENDAR_SOURCES;

  /** The month the picker is showing, which browses independently of the main grid. */
  private readonly miniMonth = signal<Date>(startOfMonth(new Date()));

  /** Heading of the mini-month picker, e.g. "November 2026". */
  protected readonly miniLabel = computed(() =>
    this.miniMonth().toLocaleDateString(undefined, { month: 'long', year: 'numeric' }));

  /** The mini-month's cells, including the days borrowed from the adjacent months. */
  protected readonly miniDays = computed(() => miniMonthDays(this.miniMonth()));

  /** Local date keys that have at least one visible event — the mini-month's dots. */
  private readonly eventDays = computed(() => daysWithEvents(this.calendar.visibleEvents()));

  /**
   * The next events from now on. Ten is enough to be useful without turning the panel into a
   * second calendar.
   */
  protected readonly upcoming = computed(() => {
    const now = Date.now();
    return this.calendar.visibleEvents()
      .filter(e => new Date(e.endsAtUtc).getTime() >= now)
      .sort((a, b) => new Date(a.startsAtUtc).getTime() - new Date(b.startsAtUtc).getTime())
      .slice(0, 10);
  });

  /** Moves the picker by a month without moving the main grid. @param direction -1 or +1. */
  protected shiftMini(direction: number): void {
    const d = this.miniMonth();
    this.miniMonth.set(new Date(d.getFullYear(), d.getMonth() + direction, 1));
  }

  /** Sends the main grid to a day picked in the mini-month. @param day The day clicked. */
  protected jumpTo(day: Date): void {
    this.calendar.requestJumpTo(day);
  }

  /** Opens an event's quick view on the main grid. @param e The event clicked. */
  protected open(e: CalendarEventDto): void {
    this.calendar.requestOpen(e.id);
  }

  /** True when a mini-month day has at least one event. @param day The day. @returns Whether to dot it. */
  protected hasEvents(day: Date): boolean {
    return this.eventDays().has(dayKey(day));
  }

  /** True when a day is today. @param day The day. @returns Whether it is today. */
  protected isToday(day: Date): boolean {
    return isSameDay(day, new Date());
  }

  /** True when a day belongs to the month being shown. @param day The day. @returns Match. */
  protected inMiniMonth(day: Date): boolean {
    return day.getMonth() === this.miniMonth().getMonth();
  }

  /** CSS class for an event's colour. @param e The event. @returns The colour class name. */
  protected colorClass(e: CalendarEventDto): string {
    return `evt-${e.color ?? 'slate'}`;
  }

  /**
   * An event's day and clock span, as the spec writes it: "Tomorrow · 14:00 – 15:00".
   * @param e The event.
   * @returns The line shown under the event's title.
   */
  protected whenLabel(e: CalendarEventDto): string {
    const start = new Date(e.startsAtUtc);
    const day = relativeDayLabel(start);
    if (e.isAllDay) return `${day} · All day`;
    const from = this.tz.formatTime(e.startsAtUtc);
    const to   = this.tz.formatTime(e.endsAtUtc);
    return `${day} · ${from} – ${to}`;
  }

  /**
   * Whether a group's events are drawn on the grid.
   * @param id The group.
   * @returns True when it is shown.
   */
  protected isVisible(id: CalendarSourceId): boolean {
    return this.calendar.isSourceVisible(id);
  }

  /** Shows or hides one group's events. @param id The group to toggle. */
  protected toggle(id: CalendarSourceId): void {
    this.calendar.toggleSource(id);
  }
}
