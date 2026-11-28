import { computed, inject, Injectable, signal } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { ConfigService } from '../core/services/config.service';
import {
  CalendarEventDto, CalendarSourceId, CreateCalendarEventRequest, UpdateCalendarEventRequest,
  calendarSourceOf,
} from '../models/calendar.model';

@Injectable({ providedIn: 'root' })
export class CalendarService {
  private readonly http   = inject(HttpClient);
  private readonly config = inject(ConfigService);
  private get apiUrl() { return `${this.config.apiBaseUrl}/calendar/events`; }

  /** Events for the range currently on screen; the grid renders straight from this. */
  readonly events = signal<CalendarEventDto[]>([]);

  /** True while a range is loading, so the page can show a spinner without its own flag. */
  readonly loading = signal(false);

  /**
   * Id of an event something outside the calendar page asked to open — a reminder in the sidebar,
   * for instance. The page watches this, opens that event's preview and clears it. Held here
   * because the sidebar and the page have no other connection.
   */
  readonly requestedEventId = signal<string | null>(null);

  /** Asks the calendar page to open one event. @param eventId The event to show. */
  requestOpen(eventId: string): void { this.requestedEventId.set(eventId); }

  /**
   * A day the sidebar's mini-month asked the main grid to jump to, or null when there is no
   * pending request. Same hand-off as {@link requestedEventId}: the picker and the grid live in
   * different components with no parent between them.
   */
  readonly requestedDate = signal<Date | null>(null);

  /** Asks the calendar page to move its main view to a day. @param day The day to show. */
  requestJumpTo(day: Date): void { this.requestedDate.set(day); }

  /** Which event groups are shown; a group missing from the map is shown. */
  readonly hiddenSources = signal<ReadonlySet<CalendarSourceId>>(new Set());

  /**
   * Flips one group between shown and hidden.
   * @param id The group to toggle.
   */
  toggleSource(id: CalendarSourceId): void {
    this.hiddenSources.update(hidden => {
      const next = new Set(hidden);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  /**
   * Whether a group is currently shown.
   * @param id The group.
   * @returns True when its events appear in the grid.
   */
  isSourceVisible(id: CalendarSourceId): boolean {
    return !this.hiddenSources().has(id);
  }

  /**
   * The events the grid should draw: everything loaded, minus the groups switched off in the
   * sidebar. The raw {@link events} stays untouched so toggling a group back needs no refetch.
   */
  readonly visibleEvents = computed(() => {
    const hidden = this.hiddenSources();
    if (hidden.size === 0) return this.events();
    return this.events().filter(e => !hidden.has(calendarSourceOf(e)));
  });

  /**
   * Lists the events visible to the caller that overlap [from, to).
   * @param workspaceId Workspace to list within.
   * @param from Range start, inclusive.
   * @param to Range end, exclusive.
   * @param channelId Optional: restrict to one channel's calendar.
   * @returns Observable of the matching events, earliest first.
   */
  list(workspaceId: string, from: Date, to: Date, channelId?: string | null): Observable<CalendarEventDto[]> {
    let params = new HttpParams()
      .set('workspaceId', workspaceId)
      .set('from', from.toISOString())
      .set('to', to.toISOString());
    if (channelId) params = params.set('channelId', channelId);

    this.loading.set(true);
    return this.http.get<CalendarEventDto[]>(this.apiUrl, { params }).pipe(
      tap({
        next:  items => { this.events.set(items); this.loading.set(false); },
        error: ()    => this.loading.set(false),
      })
    );
  }

  /**
   * Creates an event and adds it to the cached list.
   * @param request Event details.
   * @returns Observable of the created event.
   */
  create(request: CreateCalendarEventRequest): Observable<CalendarEventDto> {
    return this.http.post<CalendarEventDto>(this.apiUrl, request).pipe(
      tap(created => this.events.update(es => [...es, created]))
    );
  }

  /**
   * Updates an event and replaces it in the cached list.
   * @param id Event id.
   * @param request New details.
   * @returns Observable of the updated event.
   */
  update(id: string, request: UpdateCalendarEventRequest): Observable<CalendarEventDto> {
    return this.http.put<CalendarEventDto>(`${this.apiUrl}/${id}`, request).pipe(
      tap(updated => this.events.update(es => es.map(e => e.id === id ? updated : e)))
    );
  }

  /**
   * Deletes an event and drops it from the cached list.
   * @param id Event id.
   * @returns Observable that completes when the event is gone.
   */
  delete(id: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${id}`).pipe(
      tap(() => this.events.update(es => es.filter(e => e.id !== id)))
    );
  }
}
