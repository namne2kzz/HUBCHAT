import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { EventDialogComponent } from './event-dialog.component';
import { CalendarService } from '../../services/calendar.service';
import { ChannelService } from '../../services/channel.service';
import { ChannelDto } from '../../models/channel.model';
import { CalendarEventDto, CreateCalendarEventRequest } from '../../models/calendar.model';
import { ConfirmDialogService } from '../../services/confirm-dialog.service';
import { DisplayTimezoneService } from '../../services/display-timezone.service';

/**
 * Covers the dialog's own logic: seeding the form, the inclusive→exclusive all-day end conversion,
 * and the validation that keeps an impossible span from reaching the API.
 */
describe('EventDialogComponent', () => {
  let fixture: ComponentFixture<EventDialogComponent>;
  let calendar: jasmine.SpyObj<CalendarService>;
  let confirmDialog: jasmine.SpyObj<ConfirmDialogService>;
  let channelSvc: jasmine.SpyObj<ChannelService>;

  /** Reaches the component's protected members, which the template uses but TypeScript hides from tests. */
  interface Internals {
    title: { set(v: string): void; (): string };
    notes: { set(v: string): void };
    isAllDay: () => boolean;
    startDate: { set(v: string): void; (): string };
    endDate: { set(v: string): void; (): string };
    startLocal: { set(v: string): void; (): string };
    endLocal: { set(v: string): void; (): string };
    reminder: { set(v: number | null): void; (): number | null };
    error: () => string | null;
    spanError: () => string | null;
    canSave: () => boolean;
    submit(): void;
    remove(): Promise<void>;
    canInvite: () => boolean;
    invited: { set(v: unknown[]): void; (): unknown[] };
    inviteQuery: { set(v: string): void };
    inviteMatches: () => { id: string; name: string }[];
    invite(u: unknown): void;
    uninvite(id: string): void;
    onStartChange(v: string): void;
    onStartDateChange(v: string): void;
    toggleAllDay(allDay: boolean): void;
    startDay: () => string;
    startTime: () => string;
    endDay: () => string;
    endTime: () => string;
    spansDays: () => boolean;
    startDayLabel: () => string;
    onStartDayChange(v: string): void;
    onStartTimeChange(v: string): void;
    onEndDayChange(v: string): void;
    onEndTimeChange(v: string): void;
    onKeydown(e: KeyboardEvent): void;
  }

  const existing: CalendarEventDto = {
    id: 'e1', workspaceId: 'w1', channelId: null, ownerId: 'u1',
    title: 'Retro', notes: 'bring notes',
    startsAtUtc: '2026-11-21T09:00:00Z', endsAtUtc: '2026-11-21T10:00:00Z',
    isAllDay: false, color: 'green', reminderMinutesBefore: 30, canEdit: true,
  };

  async function create(inputs: Record<string, unknown>): Promise<Internals> {
    fixture = TestBed.createComponent(EventDialogComponent);
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
    return fixture.componentInstance as unknown as Internals;
  }

  beforeEach(async () => {
    calendar = jasmine.createSpyObj<CalendarService>('CalendarService', ['create', 'update', 'delete']);
    calendar.create.and.returnValue(of(existing));
    calendar.update.and.returnValue(of(existing));
    calendar.delete.and.returnValue(of(undefined));

    channelSvc = jasmine.createSpyObj<ChannelService>('ChannelService', ['openGroupDm']);

    confirmDialog = jasmine.createSpyObj<ConfirmDialogService>('ConfirmDialogService', ['confirm']);
    confirmDialog.confirm.and.resolveTo(true);

    await TestBed.configureTestingModule({
      imports: [EventDialogComponent],
      providers: [
        { provide: CalendarService, useValue: calendar },
        { provide: ChannelService, useValue: channelSvc },
        { provide: ConfirmDialogService, useValue: confirmDialog },
        {
          provide: DisplayTimezoneService,
          useValue: { load: () => undefined, label: () => 'UTC' } as unknown as DisplayTimezoneService,
        },
      ],
    }).compileComponents();
  });

  it('seeds the form from the event being edited', async () => {
    const c = await create({ workspaceId: 'w1', event: existing });
    expect(c.title()).toBe('Retro');
    expect(c.reminder()).toBe(30);
    expect(c.startLocal()).toContain('2026-11-21');
  });

  it('defaults a new event to a 15-minute reminder', async () => {
    const c = await create({ workspaceId: 'w1', event: null, defaultDate: new Date(2026, 10, 25) });
    expect(c.reminder()).toBe(15);
    expect(c.startDate()).toBe('2026-11-25');
  });

  it('rejects an empty title without calling the API', async () => {
    const c = await create({ workspaceId: 'w1', event: null, defaultDate: new Date(2026, 10, 25) });
    c.title.set('   ');
    c.submit();

    expect(c.error()).toContain('Title is required');
    expect(calendar.create).not.toHaveBeenCalled();
  });

  it('rejects an end that is not after the start', async () => {
    const c = await create({ workspaceId: 'w1', event: null, defaultDate: new Date(2026, 10, 25) });
    c.title.set('Standup');
    c.startLocal.set('2026-11-25T10:00');
    c.endLocal.set('2026-11-25T09:00');
    c.submit();

    expect(c.error()).toContain('end must be after');
    expect(calendar.create).not.toHaveBeenCalled();
  });

  it('sends an all-day range as UTC calendar dates with an exclusive end', async () => {
    const c = await create({ workspaceId: 'w1', event: null, defaultDate: new Date(2026, 10, 25) });
    c.title.set('Offsite');
    c.toggleAllDay(true);
    c.startDate.set('2026-11-25');
    c.endDate.set('2026-11-26'); // the user means "through the 26th"
    c.submit();

    const body = calendar.create.calls.mostRecent().args[0] as CreateCalendarEventRequest;
    expect(body.isAllDay).toBeTrue();
    // Regression (BUG-004): asserted as exact UTC instants, not getDate() — the old local-midnight
    // build sent 2026-11-24T17:00Z from a UTC+7 browser and the event landed a day early.
    expect(body.startsAtUtc).toBe('2026-11-25T00:00:00.000Z');
    // Exclusive end = the 27th, so the 26th is fully covered.
    expect(body.endsAtUtc).toBe('2026-11-27T00:00:00.000Z');
  });

  it('treats a single all-day date as covering exactly that whole day', async () => {
    const c = await create({ workspaceId: 'w1', event: null, defaultDate: new Date(2026, 10, 25) });
    c.title.set('Holiday');
    c.toggleAllDay(true);
    c.startDate.set('2026-11-25');
    c.endDate.set('');
    c.submit();

    const body = calendar.create.calls.mostRecent().args[0] as CreateCalendarEventRequest;
    expect(body.startsAtUtc).toBe('2026-11-25T00:00:00.000Z');
    expect(body.endsAtUtc).toBe('2026-11-26T00:00:00.000Z');
  });

  it('shows the inclusive last day when editing an all-day event', async () => {
    const allDay: CalendarEventDto = {
      ...existing,
      isAllDay: true,
      // Nov 25 through Nov 26, stored with the exclusive end the API uses.
      startsAtUtc: '2026-11-25T00:00:00.000Z',
      endsAtUtc: '2026-11-27T00:00:00.000Z',
    };
    const c = await create({ workspaceId: 'w1', event: allDay });

    // Round-trip must not move the event: local getters would show Nov 24 west of UTC.
    expect(c.startDate()).toBe('2026-11-25');
    expect(c.endDate()).toBe('2026-11-26');
  });

  it('re-sends an unchanged all-day event with the same span', async () => {
    const allDay: CalendarEventDto = {
      ...existing,
      isAllDay: true,
      startsAtUtc: '2026-11-25T00:00:00.000Z',
      endsAtUtc: '2026-11-27T00:00:00.000Z',
    };
    const c = await create({ workspaceId: 'w1', event: allDay });
    c.submit();

    // Opening and saving without edits must be a no-op, not a one-day slide.
    const body = calendar.update.calls.mostRecent().args[1] as CreateCalendarEventRequest;
    expect(body.startsAtUtc).toBe('2026-11-25T00:00:00.000Z');
    expect(body.endsAtUtc).toBe('2026-11-27T00:00:00.000Z');
  });

  it('surfaces an error instead of closing when the save fails', async () => {
    calendar.create.and.returnValue(throwError(() => new Error('boom')));
    const c = await create({ workspaceId: 'w1', event: null, defaultDate: new Date(2026, 10, 25) });
    c.title.set('Standup');
    c.submit();

    expect(c.error()).toContain('Could not create');
  });

  it('updates rather than creates when editing', async () => {
    const c = await create({ workspaceId: 'w1', event: existing });
    c.submit();

    expect(calendar.update).toHaveBeenCalled();
    expect(calendar.create).not.toHaveBeenCalled();
  });

  /**
   * Moving the start must carry the end with it. Without this, shifting a meeting an hour later
   * silently stretches it instead of moving it — and the user only notices in the grid.
   */
  describe('linked start and end', () => {
    it('keeps the duration when the start moves later', async () => {
      const c = await create({ workspaceId: 'w1', event: existing });
      c.startLocal.set('2026-11-21T09:00');
      c.endLocal.set('2026-11-21T10:00');

      c.onStartChange('2026-11-21T11:00');

      expect(c.endLocal()).toBe('2026-11-21T12:00');
    });

    it('keeps the duration when the start moves earlier', async () => {
      const c = await create({ workspaceId: 'w1', event: existing });
      c.startLocal.set('2026-11-21T09:00');
      c.endLocal.set('2026-11-21T10:30');

      c.onStartChange('2026-11-21T08:00');

      expect(c.endLocal()).toBe('2026-11-21T09:30');
    });

    it('shifts the all-day end by the same number of days', async () => {
      const c = await create({ workspaceId: 'w1', event: null, defaultDate: new Date(2026, 10, 25) });
      c.toggleAllDay(true);
      c.startDate.set('2026-11-25');
      c.endDate.set('2026-11-27');

      c.onStartDateChange('2026-11-28');

      expect(c.endDate()).toBe('2026-11-30');
    });
  });

  /** The inline message under the end field, which also gates the Save button. */
  describe('spanError', () => {
    it('is null for a well-ordered span', async () => {
      const c = await create({ workspaceId: 'w1', event: existing });
      expect(c.spanError()).toBeNull();
      expect(c.canSave()).toBeTrue();
    });

    it('reports an end before the start', async () => {
      const c = await create({ workspaceId: 'w1', event: existing });
      c.endLocal.set('2026-11-21T08:00');
      expect(c.spanError()).toContain('after the start');
      expect(c.canSave()).toBeFalse();
    });

    it('reports an end equal to the start — a zero-length event is not a span', async () => {
      const c = await create({ workspaceId: 'w1', event: existing });
      c.startLocal.set('2026-11-21T09:00');
      c.endLocal.set('2026-11-21T09:00');
      expect(c.spanError()).not.toBeNull();
    });

    it('allows an all-day event that starts and ends on the same day', async () => {
      const c = await create({ workspaceId: 'w1', event: null, defaultDate: new Date(2026, 10, 25) });
      c.toggleAllDay(true);
      c.startDate.set('2026-11-25');
      c.endDate.set('2026-11-25');
      expect(c.spanError()).toBeNull();
    });

    it('reports an all-day last day before the first', async () => {
      const c = await create({ workspaceId: 'w1', event: null, defaultDate: new Date(2026, 10, 25) });
      c.toggleAllDay(true);
      c.startDate.set('2026-11-25');
      c.endDate.set('2026-11-23');
      expect(c.spanError()).toContain('before the first');
    });

    it('blocks Save while the title is blank', async () => {
      const c = await create({ workspaceId: 'w1', event: existing });
      c.title.set('  ');
      expect(c.canSave()).toBeFalse();
    });
  });

  /** Deleting is irreversible, so it must never go through on a stray click. */
  describe('delete', () => {
    it('asks before deleting', async () => {
      const c = await create({ workspaceId: 'w1', event: existing });
      await c.remove();
      expect(confirmDialog.confirm).toHaveBeenCalled();
      expect(calendar.delete).toHaveBeenCalledWith('e1');
    });

    it('does nothing when the confirm is dismissed', async () => {
      confirmDialog.confirm.and.resolveTo(false);
      const c = await create({ workspaceId: 'w1', event: existing });
      await c.remove();
      expect(calendar.delete).not.toHaveBeenCalled();
    });
  });

  /**
   * The split date/time controls (spec page 9, note 2). They are views over one value, so the risk
   * is that editing one half quietly corrupts the other — each test pins down the whole value.
   */
  describe('split date and time controls', () => {
    it('splits the start into a date and a time half', async () => {
      const c = await create({ workspaceId: 'w1', event: existing });
      expect(c.startDay()).toBe(c.startLocal().split('T')[0]);
      expect(c.startTime()).toBe(c.startLocal().split('T')[1]);
    });

    it('keeps the time when only the date is changed', async () => {
      const c = await create({ workspaceId: 'w1', event: null, defaultDate: new Date(2026, 10, 21) });
      const timeBefore = c.startTime();
      c.onStartDayChange('2026-12-01');
      expect(c.startDay()).toBe('2026-12-01');
      expect(c.startTime()).toBe(timeBefore);
    });

    it('keeps the date when only the time is changed', async () => {
      const c = await create({ workspaceId: 'w1', event: null, defaultDate: new Date(2026, 10, 21) });
      const dayBefore = c.startDay();
      c.onStartTimeChange('07:30');
      expect(c.startTime()).toBe('07:30');
      expect(c.startDay()).toBe(dayBefore);
    });

    it('carries the end along when the start day moves, keeping the length', async () => {
      const c = await create({ workspaceId: 'w1', event: null, defaultDate: new Date(2026, 10, 21) });
      c.startLocal.set('2026-11-21T09:00');
      c.endLocal.set('2026-11-21T10:30');
      c.onStartDayChange('2026-11-23');
      expect(c.startLocal()).toBe('2026-11-23T09:00');
      expect(c.endLocal()).toBe('2026-11-23T10:30');   // still 90 minutes, two days later
    });

    it('carries the end along when the start time moves', async () => {
      const c = await create({ workspaceId: 'w1', event: null, defaultDate: new Date(2026, 10, 21) });
      c.startLocal.set('2026-11-21T09:00');
      c.endLocal.set('2026-11-21T10:00');
      c.onStartTimeChange('11:00');
      expect(c.endLocal()).toBe('2026-11-21T12:00');
    });

    it('reports an error when the end is before the start, and blocks Save', async () => {
      const c = await create({ workspaceId: 'w1', event: null, defaultDate: new Date(2026, 10, 21) });
      c.title.set('Retro');
      c.startLocal.set('2026-11-21T14:00');
      c.onEndTimeChange('09:00');
      expect(c.spanError()).not.toBeNull();
      expect(c.canSave()).toBeFalse();
    });

    it('does not reach the API while the span is backwards', async () => {
      const c = await create({ workspaceId: 'w1', event: null, defaultDate: new Date(2026, 10, 21) });
      c.title.set('Retro');
      c.startLocal.set('2026-11-21T14:00');
      c.onEndTimeChange('09:00');
      c.submit();
      expect(calendar.create).not.toHaveBeenCalled();
    });

    it('puts the end time on the start day, so a new end time does not jump dates', async () => {
      const c = await create({ workspaceId: 'w1', event: null, defaultDate: new Date(2026, 10, 21) });
      c.startLocal.set('2026-11-21T09:00');
      c.endLocal.set('');
      c.onEndTimeChange('10:00');
      expect(c.endDay()).toBe('2026-11-21');
    });

    it('only flags spanning days when the two dates really differ', async () => {
      const c = await create({ workspaceId: 'w1', event: null, defaultDate: new Date(2026, 10, 21) });
      c.startLocal.set('2026-11-21T22:00');
      c.endLocal.set('2026-11-21T23:00');
      expect(c.spansDays()).toBeFalse();
      c.endLocal.set('2026-11-22T01:00');
      expect(c.spansDays()).toBeTrue();
    });

    it('spells the start date out rather than showing digits', async () => {
      const c = await create({ workspaceId: 'w1', event: null, defaultDate: new Date(2026, 10, 21) });
      c.startLocal.set('2026-11-21T09:00');
      // The exact wording is the runtime's; what matters is that it is not 11/21/2026.
      expect(c.startDayLabel()).toContain('2026');
      expect(c.startDayLabel()).not.toContain('/');
    });

    it('saves on Ctrl+Enter', async () => {
      const c = await create({ workspaceId: 'w1', event: null, defaultDate: new Date(2026, 10, 21) });
      c.title.set('Retro');
      c.onKeydown(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }));
      expect(calendar.create).toHaveBeenCalled();
    });

    it('does not save on Enter alone', async () => {
      const c = await create({ workspaceId: 'w1', event: null, defaultDate: new Date(2026, 10, 21) });
      c.title.set('Retro');
      c.onKeydown(new KeyboardEvent('keydown', { key: 'Enter' }));
      expect(calendar.create).not.toHaveBeenCalled();
    });
  });

  describe('inviting people (a meeting)', () => {
    const alice = { id: 'u2', name: 'Alice', avatarUrl: null, avatarClass: 'avatar-1' };
    const bob   = { id: 'u3', name: 'Bob',   avatarUrl: null, avatarClass: 'avatar-2' };

    it('offers the invite row only on a new event outside a channel', async () => {
      let c = await create({ workspaceId: 'w1', candidates: [alice] });
      expect(c.canInvite()).toBeTrue();

      // Inside a channel the audience is already settled.
      c = await create({ workspaceId: 'w1', candidates: [alice], channelId: 'c1' });
      expect(c.canInvite()).toBeFalse();

      // Editing does not re-pick the audience: the event already has its channel.
      c = await create({ workspaceId: 'w1', candidates: [alice], event: existing });
      expect(c.canInvite()).toBeFalse();
    });

    it('hides the invite row when there is nobody to invite', async () => {
      const c = await create({ workspaceId: 'w1', candidates: [] });
      expect(c.canInvite()).toBeFalse();
    });

    it('drops people already chosen from the matches', async () => {
      const c = await create({ workspaceId: 'w1', candidates: [alice, bob] });
      expect(c.inviteMatches().length).toBe(2);

      c.invite(alice);

      expect(c.inviteMatches().map(m => m.id)).toEqual(['u3']);
      expect(c.invited().length).toBe(1);
    });

    it('creates a personal event when nobody is invited', async () => {
      const c = await create({ workspaceId: 'w1', candidates: [alice] });
      c.title.set('Solo planning');
      c.submit();

      expect(channelSvc.openGroupDm).not.toHaveBeenCalled();
      expect(calendar.create).toHaveBeenCalled();
      const body = calendar.create.calls.mostRecent().args[0] as { channelId: string | null };
      expect(body.channelId).toBeNull();
    });

    it('opens a group conversation and attaches the event to it', async () => {
      // Only the id is read here; the rest of ChannelDto is irrelevant to this path.
      channelSvc.openGroupDm.and.returnValue(of({ id: 'c9' } as ChannelDto));

      const c = await create({ workspaceId: 'w1', candidates: [alice, bob] });
      c.title.set('Design sync');
      c.invite(alice);
      c.invite(bob);
      c.submit();

      // The meeting needs somewhere to meet: the channel is created first.
      expect(channelSvc.openGroupDm).toHaveBeenCalledWith('w1', ['u2', 'u3']);
      const body = calendar.create.calls.mostRecent().args[0] as { channelId: string | null };
      expect(body.channelId).toBe('c9');
    });

    it('does not create the event when the conversation cannot be opened', async () => {
      channelSvc.openGroupDm.and.returnValue(throwError(() => new Error('nope')));

      const c = await create({ workspaceId: 'w1', candidates: [alice] });
      c.title.set('Design sync');
      c.invite(alice);
      c.submit();

      // An event attached to no channel would be a meeting nobody else can see.
      expect(calendar.create).not.toHaveBeenCalled();
      expect(c.error()).toBeTruthy();
    });
  });
});
