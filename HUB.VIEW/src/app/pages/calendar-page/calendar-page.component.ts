import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnInit, computed, effect, inject,
  signal, viewChild,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, of } from 'rxjs';
import { Router } from '@angular/router';
import { CalendarService } from '../../services/calendar.service';
import { ChannelService } from '../../services/channel.service';
import { DirectoryService } from '../../services/directory.service';
import { AuthService } from '../../services/auth.service';
import { DirectoryUser } from '../../models/directory.model';
import { DisplayTimezoneService } from '../../services/display-timezone.service';
import { StorageService } from '../../core/services/storage.service';
import { ToastService } from '../../core/services/toast.service';
import { StorageKeys } from '../../core/constants/storage-keys.constant';
import {
  CalendarDay, CalendarEventDto, CalendarViewMode, HourSlot, PositionedEvent,
} from '../../models/calendar.model';
import { EventDialogComponent } from '../../components/event-dialog/event-dialog.component';
import {
  HOUR_HEIGHT_PX, HOUR_SLOTS, WEEKDAY_LABELS, addDays, buildMonthGrid, buildWeekGrid,
  isSameDay, layoutDayEvents, minutesIntoDay, monthGridRange,
  shiftEventSpan, snapMinutes, startOfDay, startOfMonth, startOfNextDay, startOfWeek,
} from '../../utils/calendar-date.util';

/**
 * Calendar tab: month, week or day views of the user's events, with create/edit via
 * {@link EventDialogComponent}. Reminders go out through the notification pipeline, so this page
 * only manages the events themselves.
 */

/**
 * How long after a meeting ends its Join button stays. Long enough to rejoin a call that ran
 * over or that people drifted back to, short enough that yesterday's entries stop offering a
 * room nobody is in.
 */
const JOIN_WINDOW_MS = 6 * 60 * 60 * 1000;

@Component({
  selector: 'app-calendar-page',
  standalone: true,
  imports: [DatePipe, EventDialogComponent],
  templateUrl: './calendar-page.component.html',
  styleUrl: './calendar-page.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CalendarPageComponent implements OnInit {
  protected readonly calendar = inject(CalendarService);
  private readonly directory  = inject(DirectoryService);
  private readonly storage    = inject(StorageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly toast      = inject(ToastService);
  private readonly channelSvc = inject(ChannelService);
  private readonly router     = inject(Router);
  private readonly auth       = inject(AuthService);

  /** People who can be invited to a meeting created from this page. */
  protected readonly candidates = signal<DirectoryUser[]>([]);

  /**
   * Clock the Join window is measured against.
   *
   * A signal rather than a direct Date.now() so the button disappears on its own: the preview
   * can sit open past the cut-off, and a plain call would keep returning the time the popover
   * was rendered. Ticks once a minute, which is fine for a six-hour window.
   */
  private readonly now = signal(Date.now());

  /** The viewer's display timezone, shown beside the range so times are never ambiguous. */
  protected readonly tz = inject(DisplayTimezoneService);

  readonly weekdays = WEEKDAY_LABELS;
  readonly hours: readonly HourSlot[] = HOUR_SLOTS;
  readonly hourHeight = HOUR_HEIGHT_PX;

  /** The month (month view) or week/day currently on screen. */
  protected readonly anchor = signal<Date>(startOfDay(new Date()));

  protected readonly view = signal<CalendarViewMode>('month');

  /** Resolved once on init; every query is scoped to it. */
  protected readonly workspaceId = signal<string>('');

  /** The event open in the dialog, or null when creating. */
  protected readonly editing = signal<CalendarEventDto | null>(null);

  /** The day a new event should start on, set when the user clicks a cell. */
  protected readonly newEventDate = signal<Date | null>(null);

  protected readonly dialogOpen = signal(false);

  protected readonly loadFailed = signal(false);

  /** The event whose quick-view popover is open; null when none (screen spec page 8, note 2). */
  protected readonly preview = signal<CalendarEventDto | null>(null);

  /** The month the mini-month picker is showing, which can be browsed without moving the main view. */
  protected readonly miniMonth = signal<Date>(startOfMonth(new Date()));

  /** Scroll container of the time grid, so the view can jump to the current hour when it opens. */
  private readonly timeGrid = viewChild<ElementRef<HTMLElement>>('timeGrid');

  /** The grid cells for the current view. */
  protected readonly days = computed<CalendarDay[]>(() => {
    const events = this.calendar.visibleEvents();
    switch (this.view()) {
      case 'month': return buildMonthGrid(this.anchor(), events);
      case 'week':  return buildWeekGrid(this.anchor(), events);
      default:      return buildWeekGrid(this.anchor(), events)
        .filter(d => isSameDay(d.date, this.anchor()));
    }
  });

  /** Heading for the current range, e.g. "November 2026". */
  protected readonly rangeLabel = computed(() => {
    const d = this.anchor();
    if (this.view() === 'month') {
      return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    }
    if (this.view() === 'day') {
      return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
    }
    const start = startOfWeek(d);
    const end   = addDays(start, 6);
    // Within one month, name it once: "Nov 23 – 29" rather than "Nov 23 – Nov 29, 2026",
    // which repeated the month and spent a third of a phone's toolbar on the year.
    const sameMonth = start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear();
    const sameYear  = start.getFullYear() === end.getFullYear();
    const startLabel = start.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    const endLabel   = sameMonth
      ? end.toLocaleDateString(undefined, { day: 'numeric' })
      : end.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    // The year is only worth saying when the week straddles one.
    const suffix = sameYear ? '' : `, ${end.getFullYear()}`;
    return `${startLabel} – ${endLabel}${suffix}`;
  });

  /** All-day events per visible day, which sit in a strip above the hour grid. */
  protected readonly allDayRows = computed(() =>
    this.days().map(d => ({ day: d, events: d.events.filter(e => e.isAllDay) })));

  /** Timed events positioned into lanes, one list per visible day column. */
  protected readonly timedColumns = computed(() =>
    this.days().map(d => ({ day: d, boxes: layoutDayEvents(d.events, d.date) })));

  /** Minute-of-day the "now" line sits at, refreshed each minute; null when today is not in view. */
  protected readonly nowOffset = computed(() => {
    this.nowTick();
    const now = new Date();
    if (!this.days().some(d => isSameDay(d.date, now))) return null;
    return (minutesIntoDay(now, startOfDay(now)) / 60) * HOUR_HEIGHT_PX;
  });

  /** Bumped each minute so {@link nowOffset} recomputes without the whole page polling. */
  private readonly nowTick = signal(0);

  /** The event being dragged, with its snapped offset; null when nothing is moving. */
  protected readonly dragging = signal<{ event: CalendarEventDto; minutes: number } | null>(null);

  constructor() {
    const timer = setInterval(() => this.nowTick.update(n => n + 1), 60_000);
    this.destroyRef.onDestroy(() => clearInterval(timer));

    // Opening a time view on today should land on the current hour, not 00:00.
    effect(() => {
      const el = this.timeGrid()?.nativeElement;
      const offset = this.nowOffset();
      if (!el || offset === null) return;
      // One hour of lead-in, so the current slot is not flush against the top edge.
      queueMicrotask(() => { el.scrollTop = Math.max(0, offset - HOUR_HEIGHT_PX); });
    });

    // The sidebar's mini-month picks a day; move the main view to it.
    effect(() => {
      const day = this.calendar.requestedDate();
      if (!day) return;
      this.calendar.requestedDate.set(null);
      this.anchor.set(startOfDay(day));
      this.reload();
    });

    // A reminder clicked in the sidebar names an event; show it here, on the date it falls on.
    effect(() => {
      const id = this.calendar.requestedEventId();
      if (!id) return;
      const event = this.calendar.events().find(e => e.id === id);
      // Events load after the request arrives, so wait rather than clearing it.
      if (!event) return;
      this.calendar.requestedEventId.set(null);
      this.anchor.set(startOfDay(new Date(event.startsAtUtc)));
      this.preview.set(event);
    });
  }

  ngOnInit(): void {
    this.tz.load();
    this.resolveWorkspace();

    // Keeps the Join window honest while the page stays open overnight.
    const tick = setInterval(() => this.now.set(Date.now()), 60_000);
    this.destroyRef.onDestroy(() => clearInterval(tick));
  }

  /** Switches between the month, week and day grids, keeping the anchor date. @param view Target view. */
  protected setView(view: CalendarViewMode): void {
    if (this.view() === view) return;
    this.view.set(view);
    this.preview.set(null);
    this.reload();
  }

  /** Moves one month, week or day back. */
  protected previous(): void { this.shift(-1); }

  /** Moves one month, week or day forward. */
  protected next(): void { this.shift(1); }

  /** Jumps back to today. */
  protected today(): void {
    this.anchor.set(startOfDay(new Date()));
    this.miniMonth.set(startOfMonth(new Date()));
    this.reload();
  }

  /** Jumps the main view to a day picked in the mini-month. @param day The day clicked. */
  protected jumpTo(day: Date): void {
    this.anchor.set(startOfDay(day));
    this.reload();
  }

  /** True when a day falls on a Saturday or Sunday. @param day The day. @returns Whether it is a weekend. */
  protected isWeekend(day: Date): boolean {
    const wd = day.getDay();
    return wd === 0 || wd === 6;
  }

  /** True when a day is today. @param day The day. @returns Whether it is today. */
  protected isToday(day: Date): boolean {
    return isSameDay(day, new Date());
  }

  /** Opens the dialog to create an event on a day. @param day The clicked day. */
  protected openCreate(day: Date): void {
    this.preview.set(null);
    this.editing.set(null);
    this.newEventDate.set(day);
    this.dialogOpen.set(true);
  }

  /**
   * Creates an event at the hour the user clicked in a time grid.
   * @param day The column's day.
   * @param hour Hour of the slot clicked.
   */
  protected createAt(day: Date, hour: number): void {
    const at = new Date(day);
    at.setHours(hour, 0, 0, 0);
    this.openCreate(at);
  }

  /** Opens the dialog to edit an event. @param e The event to edit. */
  protected openEdit(e: CalendarEventDto): void {
    this.preview.set(null);
    this.editing.set(e);
    this.newEventDate.set(null);
    this.dialogOpen.set(true);
  }

  /** Opens the quick-view popover for an event. @param e The event. */
  protected openPreview(e: CalendarEventDto): void {
    this.preview.update(current => (current?.id === e.id ? null : e));
  }

  /** Closes the quick-view popover. */
  protected closePreview(): void {
    this.preview.set(null);
  }

  /**
   * Opens the channel an event belongs to, so a meeting leads straight to its conversation.
   * @param e The event; does nothing when it is a personal event.
   */
  /**
   * Joins the meeting an event belongs to: opens its channel and asks it to start the call.
   *
   * An event with a channel is a meeting, and this is the shortest path from the calendar
   * entry to the call itself.
   * @param e The event; does nothing when it is a personal event.
   */
  /**
   * Whether a meeting can still be joined: it has a channel, and it ended less than six hours
   * ago. A meeting that is long over leaves a button that only ever opens an empty room, so it
   * stops being offered rather than disappointing whoever presses it.
   *
   * Measured from the end, not the start, so a long meeting is joinable for its whole length.
   * @param e The event.
   * @returns True while the Join button should be shown.
   */
  protected canJoin(e: CalendarEventDto): boolean {
    if (!e.channelId) return false;
    const endedMsAgo = this.now() - new Date(e.endsAtUtc).getTime();
    return endedMsAgo < JOIN_WINDOW_MS;
  }

  protected joinMeeting(e: CalendarEventDto): void {
    if (!e.channelId) return;
    this.preview.set(null);
    this.channelSvc.requestCall(e.channelId);
    this.goToChannels();
  }

  protected openChat(e: CalendarEventDto): void {
    if (!e.channelId) return;
    this.preview.set(null);
    this.channelSvc.selectChannel(e.channelId);
    this.channelSvc.showChatPane();
    this.goToChannels();
  }

  /** Navigates to the conversation view, keeping the org alias the URL carries. */
  private goToChannels(): void {
    // The open channel is app state, not a route param — the URL only carries the org alias.
    const alias = this.router.url.split('/').filter(Boolean)[0] ?? '';
    void this.router.navigate(['/', alias, 'channels']);
  }

  /** Deletes the event shown in the popover, after the server confirms. @param e The event. */
  protected deleteFromPreview(e: CalendarEventDto): void {
    this.preview.set(null);
    this.calendar.delete(e.id).subscribe({
      error: () => this.toast.show('Could not delete the event.'),
    });
  }

  /** Closes the dialog after a save; the service already updated the cached list. */
  protected onSaved(): void {
    this.dialogOpen.set(false);
    this.editing.set(null);
  }

  /** Closes the dialog after a delete. */
  protected onDeleted(): void {
    this.dialogOpen.set(false);
    this.editing.set(null);
  }

  /** Closes the dialog without saving. */
  protected closeDialog(): void {
    this.dialogOpen.set(false);
    this.editing.set(null);
    this.newEventDate.set(null);
  }

  /** Short time label for an event chip. @param e The event. @returns e.g. "09:30", or 'All day'. */
  protected timeLabel(e: CalendarEventDto): string {
    if (e.isAllDay) return 'All day';
    return new Date(e.startsAtUtc).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }

  /** Start–end label for the quick-view popover. @param e The event. @returns e.g. "09:00 – 10:00". */
  protected spanLabel(e: CalendarEventDto): string {
    if (e.isAllDay) return 'All day';
    const fmt = (iso: string) =>
      new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    return `${fmt(e.startsAtUtc)} – ${fmt(e.endsAtUtc)}`;
  }

  /** CSS class for an event's colour. @param e The event. @returns The colour class name. */
  protected colorClass(e: CalendarEventDto): string {
    return `evt-${e.color ?? 'slate'}`;
  }

  /**
   * Inline style placing a positioned event in its day column.
   * @param box The positioned event.
   * @returns A style object for top, height and horizontal lane.
   */
  protected boxStyle(box: PositionedEvent): Record<string, string> {
    const width = 100 / box.lanes;
    return {
      top: `${box.top}px`,
      height: `${box.height}px`,
      left: `${box.lane * width}%`,
      width: `${width}%`,
    };
  }

  /** The first three events of a day cell; the rest collapse into a "+N more" row. */
  protected visibleEvents(day: CalendarDay): CalendarEventDto[] {
    return day.events.slice(0, 3);
  }

  /** How many events a day cell is hiding. @param day The day. @returns The overflow count. */
  protected hiddenCount(day: CalendarDay): number {
    return Math.max(0, day.events.length - 3);
  }

  /**
   * Starts dragging an event block to a new time (desktop only — touch scrolls instead).
   * @param e The event being moved.
   * @param down The pointer event that started the drag.
   */
  protected startDrag(e: CalendarEventDto, down: PointerEvent): void {
    if (!e.canEdit || down.pointerType === 'touch') return;
    down.preventDefault();
    const startY = down.clientY;
    const original = { startsAtUtc: e.startsAtUtc, endsAtUtc: e.endsAtUtc };

    const move = (ev: PointerEvent) => {
      const minutes = snapMinutes(((ev.clientY - startY) / HOUR_HEIGHT_PX) * 60);
      this.dragging.set({ event: e, minutes });
    };

    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      const drag = this.dragging();
      this.dragging.set(null);
      if (!drag || drag.minutes === 0) return;
      this.commitDrag(e, drag.minutes, original);
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  /** Pixel offset applied to a block while it is being dragged. @param e The event. @returns Pixels. */
  protected dragOffset(e: CalendarEventDto): number {
    const drag = this.dragging();
    return drag?.event.id === e.id ? (drag.minutes / 60) * HOUR_HEIGHT_PX : 0;
  }

  /**
   * Saves a drag and offers an undo, so a mis-drop costs one click rather than a re-edit.
   * @param e The event moved.
   * @param minutes Snapped minutes it moved by.
   * @param original The span before the drag, to restore on undo.
   */
  private commitDrag(
    e: CalendarEventDto,
    minutes: number,
    original: { startsAtUtc: string; endsAtUtc: string },
  ): void {
    const moved = shiftEventSpan(e, minutes, 0);
    this.saveSpan(e, moved, () => {
      this.toast.show('Event moved', 'Undo', () => this.saveSpan(e, original));
    });
  }

  /**
   * Writes a new span for an event.
   * @param e The event.
   * @param span The new start and end.
   * @param onDone Run after a successful save.
   */
  private saveSpan(
    e: CalendarEventDto,
    span: { startsAtUtc: string; endsAtUtc: string },
    onDone?: () => void,
  ): void {
    this.calendar.update(e.id, {
      title: e.title,
      notes: e.notes,
      startsAtUtc: span.startsAtUtc,
      endsAtUtc: span.endsAtUtc,
      isAllDay: e.isAllDay,
      color: e.color,
      reminderMinutesBefore: e.reminderMinutesBefore,
    }).subscribe({
      next: () => onDone?.(),
      error: () => this.toast.show('Could not move the event.'),
    });
  }

  /** Moves the anchor by one view-sized step. @param direction -1 back, +1 forward. */
  private shift(direction: number): void {
    const d = this.anchor();
    switch (this.view()) {
      case 'month':
        this.anchor.set(new Date(d.getFullYear(), d.getMonth() + direction, 1));
        break;
      case 'week':
        this.anchor.set(addDays(d, direction * 7));
        break;
      default:
        this.anchor.set(addDays(d, direction));
    }
    this.miniMonth.set(startOfMonth(this.anchor()));
    this.reload();
  }

  /** Fetches the events the current view needs. */
  private reload(): void {
    const wsId = this.workspaceId();
    if (!wsId) return;

    const { from, to } = this.fetchRange();

    this.loadFailed.set(false);
    this.calendar.list(wsId, from, to)
      .pipe(
        catchError(() => { this.loadFailed.set(true); return of([]); }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  /** The date window the current view needs loading. @returns Inclusive start, exclusive end. */
  private fetchRange(): { from: Date; to: Date } {
    switch (this.view()) {
      case 'month': return monthGridRange(this.anchor());
      case 'week': {
        const from = startOfWeek(this.anchor());
        return { from, to: addDays(from, 7) };
      }
      default: {
        const from = startOfDay(this.anchor());
        return { from, to: startOfNextDay(from) };
      }
    }
  }

  /**
   * Resolves the active workspace the same way the shell does — the cached repository if it is still
   * one the user belongs to, else their first. Falls back to showing the load error rather than an
   * empty calendar, so a directory failure is not mistaken for "no events".
   */
  private resolveWorkspace(): void {
    this.directory.getMyMemberships()
      .pipe(
        catchError(() => { this.loadFailed.set(true); return of(null); }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(memberships => {
        const repos = memberships?.repositories ?? [];
        if (repos.length === 0) return;

        const cached = this.storage.getString(StorageKeys.activeWorkspace);
        const active = repos.find(r => r.repositoryId === cached) ?? repos[0];
        this.workspaceId.set(active.repositoryId);
        this.reload();
        this.loadCandidates(active.repositoryId);
      });
  }

  /**
   * Loads the people who can be invited to a meeting, minus the current user.
   *
   * Failure is silent: the invite row simply does not appear, and a personal event — the
   * common case on this page — is unaffected.
   * @param workspaceId The active workspace.
   */
  private loadCandidates(workspaceId: string): void {
    this.directory.listWorkspaceMembers(workspaceId)
      .pipe(catchError(() => of([])), takeUntilDestroyed(this.destroyRef))
      .subscribe(users => {
        const me = this.auth.currentUser()?.id;
        this.candidates.set(users.filter(u => u.id !== me));
      });
  }
}
