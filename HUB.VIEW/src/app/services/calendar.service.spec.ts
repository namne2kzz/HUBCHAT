import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CalendarService } from './calendar.service';
import { ConfigService } from '../core/services/config.service';
import { CalendarEventDto } from '../models/calendar.model';

/**
 * Covers the cached-list bookkeeping: the grid renders straight from `events()`, so a create, update or
 * delete that fails to keep it in step shows the user stale data until they reload.
 */
describe('CalendarService', () => {
  let service: CalendarService;
  let http: HttpTestingController;

  const base = 'http://localhost/api/v1';
  const url = `${base}/calendar/events`;

  const event = (id: string, title = 'Standup'): CalendarEventDto => ({
    id, workspaceId: 'w1', channelId: null, ownerId: 'u1', title, notes: null,
    startsAtUtc: '2026-11-21T09:00:00Z', endsAtUtc: '2026-11-21T10:00:00Z',
    isAllDay: false, color: null, reminderMinutesBefore: 15, canEdit: true,
  });

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ConfigService, useValue: { apiBaseUrl: base, dashboardUrl: '', hubUrl: '' } },
      ],
    });
    service = TestBed.inject(CalendarService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('sends the range as UTC ISO strings and caches the result', () => {
    const from = new Date(Date.UTC(2026, 10, 1));
    const to   = new Date(Date.UTC(2026, 10, 30));

    service.list('w1', from, to).subscribe();

    const req = http.expectOne(r => r.url === url);
    expect(req.request.params.get('workspaceId')).toBe('w1');
    expect(req.request.params.get('from')).toBe(from.toISOString());
    expect(req.request.params.get('to')).toBe(to.toISOString());
    expect(req.request.params.has('channelId')).toBeFalse();

    req.flush([event('e1')]);
    expect(service.events().map(e => e.id)).toEqual(['e1']);
    expect(service.loading()).toBeFalse();
  });

  it('clears loading when the range request fails', () => {
    service.list('w1', new Date(), new Date()).subscribe({ error: () => undefined });
    http.expectOne(r => r.url === url).flush('nope', { status: 500, statusText: 'Server Error' });

    // A stuck spinner would leave the page looking permanently busy.
    expect(service.loading()).toBeFalse();
  });

  it('adds a created event to the cached list', () => {
    service.create({
      workspaceId: 'w1', channelId: null, title: 'Review', notes: null,
      startsAtUtc: '2026-11-21T09:00:00Z', endsAtUtc: '2026-11-21T10:00:00Z',
      isAllDay: false, color: null, reminderMinutesBefore: null,
    }).subscribe();

    http.expectOne(url).flush(event('e2', 'Review'));
    expect(service.events().map(e => e.id)).toEqual(['e2']);
  });

  it('replaces the updated event in place rather than appending it', () => {
    service.list('w1', new Date(), new Date()).subscribe();
    http.expectOne(r => r.url === url).flush([event('e1', 'Standup'), event('e2')]);

    service.update('e1', {
      title: 'Renamed', notes: null,
      startsAtUtc: '2026-11-21T09:00:00Z', endsAtUtc: '2026-11-21T10:00:00Z',
      isAllDay: false, color: null, reminderMinutesBefore: null,
    }).subscribe();
    http.expectOne(`${url}/e1`).flush(event('e1', 'Renamed'));

    expect(service.events().length).toBe(2);
    expect(service.events().find(e => e.id === 'e1')!.title).toBe('Renamed');
  });

  it('drops a deleted event from the cached list', () => {
    service.list('w1', new Date(), new Date()).subscribe();
    http.expectOne(r => r.url === url).flush([event('e1'), event('e2')]);

    service.delete('e1').subscribe();
    http.expectOne(`${url}/e1`).flush(null);

    expect(service.events().map(e => e.id)).toEqual(['e2']);
  });
});
