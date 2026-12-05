import {
  ChangeDetectionStrategy, Component, ElementRef, HostListener, OnInit, computed, inject, input,
  output, signal, viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { switchMap } from 'rxjs';
import { CalendarService } from '../../services/calendar.service';
import { ChannelService } from '../../services/channel.service';
import { DirectoryUser } from '../../models/directory.model';
import { UserAvatarComponent } from '../user-avatar/user-avatar.component';
import { ConfirmDialogService } from '../../services/confirm-dialog.service';
import { DisplayTimezoneService } from '../../services/display-timezone.service';
import {
  CalendarEventDto, EVENT_COLOR_LABELS, EVENT_COLORS, EventColor, REMINDER_OPTIONS,
} from '../../models/calendar.model';
import { AppDropdownComponent } from '../app-dropdown/app-dropdown.component';
import {
  addDaysUtc, fromDateInputUtc, joinDateTime, startOfDay, toDateInput, toDateInputUtc,
  toDatetimeLocal, normaliseTimeInput
} from '../../utils/calendar-date.util';

/**
 * Modal dialog for creating or editing a calendar event.
 * Emits the saved event so the page can refresh its grid without a round trip.
 */
/** A complete 24-hour time; anything else is still being typed. */
const VALID_TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

@Component({
  selector: 'app-event-dialog',
  standalone: true,
  imports: [FormsModule, AppDropdownComponent, UserAvatarComponent],
  templateUrl: './event-dialog.component.html',
  styleUrl: './event-dialog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EventDialogComponent implements OnInit {
  private readonly calendar = inject(CalendarService);
  private readonly channelSvc = inject(ChannelService);
  private readonly confirmDialog = inject(ConfirmDialogService);

  /** The viewer's display timezone, shown under the time fields so the span is never ambiguous. */
  protected readonly tz = inject(DisplayTimezoneService);

  /** Workspace the event belongs to. */
  readonly workspaceId = input.required<string>();

  /** The event being edited, or null to create a new one. */
  readonly event = input<CalendarEventDto | null>(null);

  /** Day the user clicked, used to seed a new event's time. */
  readonly defaultDate = input<Date | null>(null);

  /** Channel to attach a new event to; null makes it personal. */
  readonly channelId = input<string | null>(null);

  /**
   * People who can be invited, for an event created outside a channel.
   *
   * Empty hides the invite row entirely, which is what an event opened from inside a channel
   * wants: that one already has its audience.
   */
  readonly candidates = input<DirectoryUser[]>([]);

  /** People invited to a new event. Choosing anyone turns it into a group conversation. */
  protected readonly invited = signal<DirectoryUser[]>([]);
  /** Search text for the invite picker. */
  protected readonly inviteQuery = signal('');

  /** Candidates matching the search and not already chosen. */
  protected readonly inviteMatches = computed(() => {
    const chosen = new Set(this.invited().map(m => m.id));
    const q = this.inviteQuery().toLowerCase().trim();
    return this.candidates()
      .filter(m => !chosen.has(m.id) && (!q || m.name.toLowerCase().includes(q)))
      .slice(0, 6);
  });

  /** Whether the invite row is offered: only when creating, and only outside a channel. */
  protected readonly canInvite = computed(() =>
    !this.event() && !this.channelId() && this.candidates().length > 0);

  /** Adds someone to the invite list. @param user The person to invite. */
  protected invite(user: DirectoryUser): void {
    this.invited.update(list => [...list, user]);
    this.inviteQuery.set('');
  }

  /** Removes someone from the invite list. @param id The person's id. */
  protected uninvite(id: string): void {
    this.invited.update(list => list.filter(m => m.id !== id));
  }

  /** Emits the created or updated event. */
  readonly saved = output<CalendarEventDto>();

  /** Emits the id of a deleted event. */
  readonly deleted = output<string>();

  /** Emits when the dialog should close without saving. */
  readonly closed = output<void>();

  readonly colors = EVENT_COLORS;
  readonly colorLabels = EVENT_COLOR_LABELS;
  readonly reminderOptions = REMINDER_OPTIONS;

  /** The title field, autofocused on create (spec page 9, note 1). */
  private readonly titleInput = viewChild<ElementRef<HTMLInputElement>>('titleInput');

  protected readonly title    = signal('');
  protected readonly notes    = signal('');
  protected readonly isAllDay = signal(false);
  protected readonly color    = signal<EventColor | null>(null);
  protected readonly reminder = signal<number | null>(null);
  protected readonly loading  = signal(false);
  protected readonly error    = signal<string | null>(null);

  /** `datetime-local` value for the start when not all-day. */
  protected readonly startLocal = signal('');
  /** `datetime-local` value for the end when not all-day. */
  protected readonly endLocal   = signal('');
  /** `date` value for the start when all-day. */
  protected readonly startDate  = signal('');
  /** `date` value for the end (inclusive, as the user reads it) when all-day. */
  protected readonly endDate     = signal('');

  /** True when editing an existing event rather than creating one. */
  protected readonly isEdit = computed(() => this.event() !== null);

  // ── Date and time as separate controls (spec page 9, note 2) ─────────────
  // `11/21/2026 10:51 PM` in a single datetime-local box is what the spec calls unreadable. These
  // are views over startLocal/endLocal, so validation and submit keep working on one value.

  /** The start's date half, `YYYY-MM-DD`. */
  protected readonly startDay  = computed(() => this.startLocal().split('T')[0] ?? '');
  /** The start's time half, `HH:mm`. */
  protected readonly startTime = computed(() => this.startLocal().split('T')[1] ?? '');
  /** The end's date half, `YYYY-MM-DD`. */
  protected readonly endDay    = computed(() => this.endLocal().split('T')[0] ?? '');
  /** The end's time half, `HH:mm`. */
  protected readonly endTime   = computed(() => this.endLocal().split('T')[1] ?? '');

  /** True when the event ends on a different day than it starts, which the end date then has to show. */
  protected readonly spansDays = computed(() =>
    this.startDay() !== '' && this.endDay() !== '' && this.startDay() !== this.endDay());

  /**
   * The start date spelled out, as the spec shows it ("Sat, Nov 21, 2026") rather than as digits.
   */
  protected readonly startDayLabel = computed(() => {
    const d = this.startLocal() ? new Date(this.startLocal()) : null;
    return d && !Number.isNaN(d.getTime())
      ? d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
      : '';
  });

  /**
   * Error shown under the end field while the span is back to front, so it is caught before Save
   * rather than after (spec page 9, note 2). Null when the span is fine.
   */
  protected readonly spanError = computed<string | null>(() => {
    if (this.isAllDay()) {
      const start = this.startDate();
      const end   = this.endDate();
      if (!start || !end) return null;
      return end < start ? 'The last day cannot be before the first.' : null;
    }
    const start = this.startLocal();
    const end   = this.endLocal();
    if (!start || !end) return null;
    // Both are `YYYY-MM-DDTHH:mm` in the same zone, so a string compare is a time compare.
    return end <= start ? 'The end must be after the start.' : null;
  });

  /** True when the form is complete and consistent — drives the Save button. */
  protected readonly canSave = computed(() =>
    this.title().trim().length > 0 && this.spanError() === null && !this.loading());

  /** Dialog heading. */
  protected readonly heading = computed(() => this.isEdit() ? 'Edit event' : 'New event');

  /**
   * Seeds the form once the inputs are bound. The dialog is created fresh each time it opens, so this
   * runs exactly once per open and never has to re-sync.
   */
  ngOnInit(): void {
    this.tz.load();
    const existing = this.event();
    if (existing) {
      this.seedFrom(existing);
    } else {
      this.seedNew(this.defaultDate() ?? new Date());
      // Creating: the title is the first thing to type, so put the caret there.
      queueMicrotask(() => this.titleInput()?.nativeElement.focus());
    }
  }

  /** Ctrl/Cmd+Enter saves from anywhere in the form (spec page 9, note 5). */
  @HostListener('document:keydown', ['$event'])
  protected onKeydown(e: KeyboardEvent): void {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      this.submit();
    }
  }

  /**
   * Updates the start and carries the end with it, keeping the event's length — moving a meeting an
   * hour later should not also have to be done twice (spec page 9, note 2).
   * @param value The new `datetime-local` value.
   */
  protected onStartChange(value: string): void {
    const previous = this.startLocal();
    this.startLocal.set(value);

    const from = previous ? new Date(previous) : null;
    const to   = value ? new Date(value) : null;
    const end  = this.endLocal() ? new Date(this.endLocal()) : null;
    if (!from || !to || !end || Number.isNaN(to.getTime())) return;

    const shifted = new Date(end.getTime() + (to.getTime() - from.getTime()));
    this.endLocal.set(toDatetimeLocal(shifted));
  }

  /**
   * Updates the start's date half, keeping its time. @param day A `YYYY-MM-DD` value.
   */
  protected onStartDayChange(day: string): void {
    this.onStartChange(joinDateTime(day, this.startTime()));
  }

  /**
   * Updates the start's time half, keeping its date. @param time An `HH:mm` value.
   */
  protected onStartTimeChange(time: string): void {
    // Ignore a half-typed value: "9" on the way to "930" is not 09:00, and acting on it would
    // drag the end time somewhere the user never asked for (and produced NaN when unparseable).
    if (!VALID_TIME.test(time)) return;
    this.onStartChange(joinDateTime(this.startDay(), time));
  }

  /** Tidies the start time on blur, so "9" or "930" becomes "09:00"/"09:30". @param e The blur. */
  protected normaliseStartTime(e: Event): void {
    // Read the field, not the signal: a half-typed "930" never reached the signal, so asking
    // the signal would just hand back the old time and leave "930" sitting in the box.
    const el = e.target as HTMLInputElement;
    const t = normaliseTimeInput(el.value);
    if (t) { this.onStartTimeChange(t); } else { el.value = this.startTime(); }
  }

  /** Tidies the end time on blur, by the same rule as {@link normaliseStartTime}. @param e The blur. */
  protected normaliseEndTime(e: Event): void {
    const el = e.target as HTMLInputElement;
    const t = normaliseTimeInput(el.value);
    if (t) { this.onEndTimeChange(t); } else { el.value = this.endTime(); }
  }

  /**
   * Updates the end's date half, keeping its time. @param day A `YYYY-MM-DD` value.
   */
  protected onEndDayChange(day: string): void {
    this.endLocal.set(joinDateTime(day, this.endTime()));
  }

  /**
   * Updates the end's time half. The end's date follows the start unless the event already spans
   * days, so picking an end time earlier in the clock does not silently move it to another date.
   * @param time An `HH:mm` value.
   */
  protected onEndTimeChange(time: string): void {
    if (!VALID_TIME.test(time)) return;
    this.endLocal.set(joinDateTime(this.endDay() || this.startDay(), time));
  }

  /**
   * Updates the all-day start and carries the end date with it, by the same reasoning as
   * {@link onStartChange}.
   * @param value The new `date` value.
   */
  protected onStartDateChange(value: string): void {
    const previous = fromDateInputUtc(this.startDate());
    this.startDate.set(value);

    const next = fromDateInputUtc(value);
    const end  = fromDateInputUtc(this.endDate());
    if (!previous || !next || !end) return;

    const days = Math.round((next.getTime() - previous.getTime()) / 86_400_000);
    this.endDate.set(toDateInputUtc(addDaysUtc(end, days)));
  }

  /** Toggles all-day, carrying the chosen day across the two input styles. @param allDay New state. */
  protected toggleAllDay(allDay: boolean): void {
    if (allDay) {
      const start = this.startLocal() ? new Date(this.startLocal()) : new Date();
      this.startDate.set(toDateInput(start));
      this.endDate.set(toDateInput(start));
    } else {
      const base = this.startDate() ? new Date(`${this.startDate()}T09:00`) : new Date();
      this.startLocal.set(toDatetimeLocal(base));
      this.endLocal.set(toDatetimeLocal(new Date(base.getTime() + 60 * 60 * 1000)));
    }
    this.isAllDay.set(allDay);
  }

  /** Validates and saves the event (create or update). */
  protected submit(): void {
    const title = this.title().trim();
    if (!title) { this.error.set('Title is required.'); return; }
    if (title.length > 200) { this.error.set('Title must be 200 characters or fewer.'); return; }

    const spanError = this.spanError();
    if (spanError) { this.error.set(spanError); return; }

    const span = this.resolveSpan();
    if (!span) { this.error.set('Pick a start and an end.'); return; }

    this.loading.set(true);
    this.error.set(null);

    const body = {
      title,
      notes: this.notes().trim() || null,
      startsAtUtc: span.start.toISOString(),
      endsAtUtc: span.end.toISOString(),
      isAllDay: this.isAllDay(),
      color: this.color(),
      reminderMinutesBefore: this.reminder(),
    };

    const existing = this.event();
    const invited = this.invited();

    // Built inside the branch, not before it: calling create() to build an observable would
    // fire the request even while editing, because these service methods are not cold.
    const request$ = existing
      ? this.calendar.update(existing.id, body)
      // Inviting people makes the event a meeting, and a meeting needs somewhere to meet: the
      // group conversation is opened first, then the event is attached to it. That channel is
      // also what the Join button later starts the call in.
      : invited.length
        ? this.channelSvc.openGroupDm(this.workspaceId(), invited.map(m => m.id)).pipe(
            switchMap(channel => this.calendar.create(
              { ...body, workspaceId: this.workspaceId(), channelId: channel.id })))
        : this.calendar.create({ ...body, workspaceId: this.workspaceId(), channelId: this.channelId() });

    request$.subscribe({
      next: saved => { this.loading.set(false); this.saved.emit(saved); },
      error: () => {
        this.loading.set(false);
        this.error.set(existing ? 'Could not save the event. Try again.' : 'Could not create the event. Try again.');
      },
    });
  }

  /** Deletes the event being edited, after confirming — it cannot be undone. */
  protected async remove(): Promise<void> {
    const existing = this.event();
    if (!existing) return;

    const ok = await this.confirmDialog.confirm({
      title: 'Delete this event?',
      description: `"${existing.title}" will be removed for everyone who can see it. This cannot be undone.`,
      confirmText: 'Delete',
      tone: 'danger',
    });
    if (!ok) return;

    this.loading.set(true);
    this.error.set(null);
    this.calendar.delete(existing.id).subscribe({
      next: () => { this.loading.set(false); this.deleted.emit(existing.id); },
      error: () => { this.loading.set(false); this.error.set('Could not delete the event. Try again.'); },
    });
  }

  /** Picks an event colour, or clears it when the same swatch is clicked again. @param c Colour token. */
  protected pickColor(c: EventColor): void {
    this.color.update(current => current === c ? null : c);
  }

  /** Closes the dialog when the backdrop is clicked. @param event Mouse event. */
  protected onBackdrop(event: MouseEvent): void {
    if ((event.target as HTMLElement).classList.contains('dialog-backdrop')) this.closed.emit();
  }

  /** Escape closes the dialog, matching the other dialogs. */
  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.closed.emit();
  }

  /**
   * Turns the form's inputs back into a UTC span.
   * @returns The start and end, or null when the inputs are incomplete.
   * @remarks
   * All-day uses an inclusive end date in the UI (people read "to Friday" as including Friday) but the
   * API's end is exclusive, so the last day is pushed forward by one.
   */
  private resolveSpan(): { start: Date; end: Date } | null {
    if (this.isAllDay()) {
      // UTC midnight, not local: an all-day date is a calendar date, and local midnight would
      // serialize to the day before east of UTC.
      const start = fromDateInputUtc(this.startDate());
      if (!start) return null;
      const lastDay = fromDateInputUtc(this.endDate()) ?? start;
      const end = addDaysUtc(lastDay < start ? start : lastDay, 1);
      return { start, end };
    }

    if (!this.startLocal() || !this.endLocal()) return null;
    return { start: new Date(this.startLocal()), end: new Date(this.endLocal()) };
  }

  /** Fills the form from an existing event. @param e The event to edit. */
  private seedFrom(e: CalendarEventDto): void {
    this.title.set(e.title);
    this.notes.set(e.notes ?? '');
    this.isAllDay.set(e.isAllDay);
    this.color.set((e.color as EventColor | null) ?? null);
    this.reminder.set(e.reminderMinutesBefore);

    const start = new Date(e.startsAtUtc);
    const end   = new Date(e.endsAtUtc);
    if (e.isAllDay) {
      // Read in UTC to match how all-day dates are stored; local getters would show the previous day
      // west of UTC and make a round-trip edit move the event.
      this.startDate.set(toDateInputUtc(start));
      // The stored end is exclusive; show the last covered day instead.
      this.endDate.set(toDateInputUtc(addDaysUtc(end, -1)));
    } else {
      this.startLocal.set(toDatetimeLocal(start));
      this.endLocal.set(toDatetimeLocal(end));
    }
  }

  /** Seeds a new event on the given day at the next hour. @param day The clicked day. */
  private seedNew(day: Date): void {
    const now = new Date();
    const start = startOfDay(day);
    // Clicking a future day opens at 09:00; clicking today opens at the next whole hour, which is
    // nearly always what someone adding an event right now wants.
    const sameDay = start.toDateString() === startOfDay(now).toDateString();
    start.setHours(sameDay ? now.getHours() + 1 : 9, 0, 0, 0);

    this.startLocal.set(toDatetimeLocal(start));
    this.endLocal.set(toDatetimeLocal(new Date(start.getTime() + 60 * 60 * 1000)));
    this.startDate.set(toDateInput(start));
    this.endDate.set(toDateInput(start));
    this.reminder.set(15);
  }
}
