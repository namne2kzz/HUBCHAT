import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { CalendarPageComponent } from './calendar-page.component';
import { CalendarService } from '../../services/calendar.service';
import { DirectoryService } from '../../services/directory.service';
import { ConfigService } from '../../core/services/config.service';
import { DisplayTimezoneService } from '../../services/display-timezone.service';
import { UserMemberships } from '../../models/directory.model';
import { CalendarEventDto } from '../../models/calendar.model';

/** Covers workspace resolution and that the grid renders the events the service returns. */
describe('CalendarPageComponent', () => {
  let fixture: ComponentFixture<CalendarPageComponent>;
  let calendar: CalendarService;
  let listSpy: jasmine.Spy<CalendarService['list']>;

  const memberships: UserMemberships = {
    userId: 'u1', isGlobalAdmin: false, orgId: 'o1', orgAlias: 'acme', orgName: 'Acme',
    repositories: [{
      repositoryId: 'w1', repositoryName: 'Repo', repositoryCode: 'RP', isArchived: false,
      roleId: 'r1', roleName: 'Dev', permissions: [], defaultRole: 'Dev',
    }],
  };

  const event = (id: string): CalendarEventDto => ({
    id, workspaceId: 'w1', channelId: null, ownerId: 'u1', title: 'Standup', notes: null,
    startsAtUtc: new Date().toISOString(), endsAtUtc: new Date(Date.now() + 3600_000).toISOString(),
    isAllDay: false, color: 'blue', reminderMinutesBefore: 15, canEdit: true,
  });

  beforeEach(async () => {
    const directory = jasmine.createSpyObj<DirectoryService>(
      'DirectoryService', ['getMyMemberships', 'listWorkspaceMembers']);
    directory.getMyMemberships.and.returnValue(of(memberships));
    // Invite candidates: not what these specs assert on, but the page asks for them on load.
    directory.listWorkspaceMembers.and.returnValue(of([]));

    const tz = {
      load: () => undefined,
      label: () => 'Asia/Saigon (UTC+07:00)',
      formatInstant: (iso: string) => iso,
    } as unknown as DisplayTimezoneService;

    await TestBed.configureTestingModule({
      imports: [CalendarPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: DirectoryService, useValue: directory },
        { provide: ConfigService, useValue: { apiBaseUrl: 'http://localhost/api/v1', dashboardUrl: '', hubUrl: '' } },
        { provide: DisplayTimezoneService, useValue: tz },
      ],
    }).compileComponents();

    // The real service, with only the HTTP call stubbed: a hand-written fake of it had already
    // drifted six members behind (visibleEvents, hiddenSources, requestOpen…), so the signals the
    // template reads were missing entirely.
    calendar = TestBed.inject(CalendarService);
    listSpy = spyOn(calendar, 'list').and.callFake(() => {
      calendar.events.set([event('e1')]);
      return of([event('e1')]);
    });

    fixture = TestBed.createComponent(CalendarPageComponent);
    fixture.detectChanges();
  });

  it('resolves the workspace from memberships and loads that range', () => {
    expect(listSpy).toHaveBeenCalled();
    expect(listSpy.calls.mostRecent().args[0]).toBe('w1');
  });

  it('renders whole weeks of day cells', () => {
    const cells = fixture.nativeElement.querySelectorAll('.cal-cell');
    expect(cells.length % 7).toBe(0);
    expect(cells.length).toBeGreaterThan(0);
  });

  it('renders the events returned for the range', () => {
    expect(fixture.nativeElement.querySelectorAll('.cal-event').length).toBeGreaterThan(0);
  });

  it('refetches when the view switches to week', () => {
    const before = listSpy.calls.count();
    (fixture.componentInstance as unknown as { setView(v: 'week'): void }).setView('week');
    fixture.detectChanges();
    expect(listSpy.calls.count()).toBeGreaterThan(before);
  });

  it('shows the day, week and month options', () => {
    const labels = Array.from(fixture.nativeElement.querySelectorAll('.segmented-opt'))
      .map(b => (b as HTMLElement).textContent?.trim());
    expect(labels).toEqual(['Day', 'Week', 'Month']);
  });

  it('renders a mini-month of whole weeks', () => {
    expect(fixture.nativeElement.querySelectorAll('.mini-day').length % 7).toBe(0);
  });

  it('switches to the hour grid for the week view', () => {
    const page = fixture.componentInstance as unknown as { setView(v: 'week'): void };
    page.setView('week');
    fixture.detectChanges();
    // 24 rows per visible day column, plus the gutter's own 24.
    expect(fixture.nativeElement.querySelectorAll('.cal-slot').length).toBe(24 * 7);
    expect(fixture.nativeElement.querySelector('.cal-grid')).toBeNull();
  });

  it('narrows the fetched range to one day in day view', () => {
    const page = fixture.componentInstance as unknown as { setView(v: 'day'): void };
    page.setView('day');
    const [, from, to] = listSpy.calls.mostRecent().args as [string, Date, Date];
    expect(to.getTime() - from.getTime()).toBe(86_400_000);
  });

  it('opens a quick view rather than the editor when an event is clicked', () => {
    (fixture.nativeElement.querySelector('.cal-event') as HTMLElement).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.preview')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('app-event-dialog')).toBeNull();
  });

  it('closes the quick view on a backdrop click', () => {
    (fixture.nativeElement.querySelector('.cal-event') as HTMLElement).click();
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.preview-backdrop') as HTMLElement).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.preview')).toBeNull();
  });

  describe('the Join window', () => {
    const HOUR = 3600_000;

    /** A meeting (an event with a channel) that ended `hoursAgo` hours ago. */
    const meeting = (hoursAgo: number): CalendarEventDto => ({
      ...event('m1'),
      channelId: 'c1',
      startsAtUtc: new Date(Date.now() - (hoursAgo + 1) * HOUR).toISOString(),
      endsAtUtc: new Date(Date.now() - hoursAgo * HOUR).toISOString(),
    });

    /** Reaches canJoin, which the template calls but TypeScript keeps protected. */
    const canJoin = (e: CalendarEventDto): boolean =>
      (fixture.componentInstance as unknown as { canJoin(e: CalendarEventDto): boolean }).canJoin(e);

    it('offers Join while the meeting is running', () => {
      // Ended "-1 hours ago" — it is still going.
      expect(canJoin(meeting(-1))).toBeTrue();
    });

    it('still offers Join just inside six hours after it ended', () => {
      expect(canJoin(meeting(5.9))).toBeTrue();
    });

    it('stops offering Join once six hours have passed', () => {
      // The room would be empty, so the button would only disappoint whoever pressed it.
      expect(canJoin(meeting(6.1))).toBeFalse();
    });

    it('never offers Join for a personal event', () => {
      expect(canJoin({ ...meeting(0), channelId: null })).toBeFalse();
    });
  });
});
