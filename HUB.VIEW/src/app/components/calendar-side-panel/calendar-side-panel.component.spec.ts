import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { CalendarSidePanelComponent } from './calendar-side-panel.component';
import { CalendarService } from '../../services/calendar.service';
import { CalendarEventDto } from '../../models/calendar.model';

/**
 * This panel decides what the user believes is coming up, and which events the grid draws at all.
 * Listing a finished event as "upcoming", or hiding a calendar that is switched on, both mislead
 * in ways nothing else on the screen corrects.
 */
describe('CalendarSidePanelComponent', () => {
  let fixture: ComponentFixture<CalendarSidePanelComponent>;
  let component: CalendarSidePanelComponent;
  let calendar: CalendarService;

  const hoursFromNow = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

  const event = (over: Partial<CalendarEventDto>): CalendarEventDto => ({
    id: 'e1', workspaceId: 'w1', channelId: null, ownerId: 'u1',
    title: 'Event', notes: null,
    startsAtUtc: hoursFromNow(2), endsAtUtc: hoursFromNow(3),
    isAllDay: false, color: 'blue', reminderMinutesBefore: null, canEdit: true,
    ...over,
  });

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CalendarSidePanelComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(CalendarSidePanelComponent);
    component = fixture.componentInstance;
    calendar = TestBed.inject(CalendarService);
  });

  /** Reaches the protected members the template drives. */
  const inner = () => component as unknown as {
    upcoming: () => CalendarEventDto[];
    whenLabel(e: CalendarEventDto): string;
    hasEvents(day: Date): boolean;
    isVisible(id: 'mine' | 'channel'): boolean;
    toggle(id: 'mine' | 'channel'): void;
    jumpTo(day: Date): void;
    open(e: CalendarEventDto): void;
    miniLabel: () => string;
  };

  it('leaves out events that have already finished', () => {
    calendar.events.set([
      event({ id: 'past',   startsAtUtc: hoursFromNow(-3), endsAtUtc: hoursFromNow(-2) }),
      event({ id: 'future', startsAtUtc: hoursFromNow(1),  endsAtUtc: hoursFromNow(2) }),
    ]);
    fixture.detectChanges();
    expect(inner().upcoming().map(e => e.id)).toEqual(['future']);
  });

  it('keeps an event that started but has not ended, since it is still happening', () => {
    calendar.events.set([
      event({ id: 'running', startsAtUtc: hoursFromNow(-1), endsAtUtc: hoursFromNow(1) }),
    ]);
    fixture.detectChanges();
    expect(inner().upcoming().map(e => e.id)).toEqual(['running']);
  });

  it('orders by start time, so the first row really is the next event', () => {
    calendar.events.set([
      event({ id: 'later', startsAtUtc: hoursFromNow(5), endsAtUtc: hoursFromNow(6) }),
      event({ id: 'soon',  startsAtUtc: hoursFromNow(1), endsAtUtc: hoursFromNow(2) }),
    ]);
    fixture.detectChanges();
    expect(inner().upcoming().map(e => e.id)).toEqual(['soon', 'later']);
  });

  it('never shows a raw UTC string in the time line', () => {
    const e = event({});
    fixture.detectChanges();
    const label = inner().whenLabel(e);
    expect(label).not.toContain('UTC');
    expect(label).not.toContain('Z');
    expect(label).toContain('·');
  });

  it('says All day instead of a clock span for an all-day event', () => {
    fixture.detectChanges();
    expect(inner().whenLabel(event({ isAllDay: true }))).toContain('All day');
  });

  it('hides a calendar from the grid when its row is switched off', () => {
    calendar.events.set([
      event({ id: 'mine',    channelId: null }),
      event({ id: 'channel', channelId: 'c1' }),
    ]);
    fixture.detectChanges();

    expect(inner().isVisible('channel')).toBeTrue();
    inner().toggle('channel');

    expect(inner().isVisible('channel')).toBeFalse();
    expect(calendar.visibleEvents().map(e => e.id)).toEqual(['mine']);
    // ...and the hidden event leaves the Upcoming list with it.
    expect(inner().upcoming().map(e => e.id)).toEqual(['mine']);
  });

  it('restores the hidden calendar on a second toggle', () => {
    calendar.events.set([event({ id: 'channel', channelId: 'c1' })]);
    fixture.detectChanges();
    inner().toggle('channel');
    inner().toggle('channel');
    expect(calendar.visibleEvents().map(e => e.id)).toEqual(['channel']);
  });

  it('asks the grid to move when a mini-month day is clicked', () => {
    fixture.detectChanges();
    const day = new Date(2026, 11, 1);
    inner().jumpTo(day);
    expect(calendar.requestedDate()?.getTime()).toBe(day.getTime());
  });

  it('asks the grid to open an event that is clicked', () => {
    fixture.detectChanges();
    inner().open(event({ id: 'e9' }));
    expect(calendar.requestedEventId()).toBe('e9');
  });

  it('dots only the days that have a visible event', () => {
    const start = new Date();
    start.setHours(10, 0, 0, 0);
    const end = new Date(start.getTime() + 3_600_000);
    calendar.events.set([
      event({ id: 'c', channelId: 'c1', startsAtUtc: start.toISOString(), endsAtUtc: end.toISOString() }),
    ]);
    fixture.detectChanges();
    expect(inner().hasEvents(start)).toBeTrue();

    // Hiding that calendar must take its dot away too.
    inner().toggle('channel');
    expect(inner().hasEvents(start)).toBeFalse();
  });
});
