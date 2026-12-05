import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { catchError, forkJoin, map, Observable, of, shareReplay, tap } from 'rxjs';
import { ConfigService } from '../core/services/config.service';
import { DirectoryUser, UserMemberships, WorkItemContext } from '../models/directory.model';
import { skipErrorToast } from '../core/http/http-context';

/**
 * Resolves DASHBOARD directory data (users, memberships, work items) via the HUB dashboard-gateway.
 * User lookups are memoised for the session — author names don't change mid-session.
 */
@Injectable({ providedIn: 'root' })
export class DirectoryService {
  private readonly http   = inject(HttpClient);
  private readonly config = inject(ConfigService);
  private get apiUrl() { return `${this.config.apiBaseUrl}/directory`; }

  private readonly userCache = new Map<string, Observable<DirectoryUser>>();

  /**
   * Gets a user's profile (name + avatar class). Memoised per id.
   * @param id User id.
   * @returns Observable of the profile.
   */
  getUser(id: string): Observable<DirectoryUser> {
    let cached = this.userCache.get(id);
    if (!cached) {
      cached = this.http.get<DirectoryUser>(`${this.apiUrl}/users/${id}`).pipe(shareReplay(1));
      this.userCache.set(id, cached);
    }
    return cached;
  }

  /**
   * Gets several user profiles in one request, reusing whatever {@link getUser} already memoised.
   * @param ids User ids; duplicates are ignored.
   * @returns Observable of the profiles that exist, in no guaranteed order.
   */
  getUsers(ids: readonly string[]): Observable<DirectoryUser[]> {
    const wanted = [...new Set(ids)];
    if (!wanted.length) return of([]);

    const cached  = wanted.filter(id => this.userCache.has(id));
    const missing = wanted.filter(id => !this.userCache.has(id));

    // Every id already memoised — no request at all.
    if (!missing.length) return forkJoin(cached.map(id => this.getUser(id)));

    // One request for the whole missing set, then seeded into the per-id cache so a later getUser()
    // for any of them is served without another round-trip.
    const fetched$ = this.http
      .get<DirectoryUser[]>(`${this.apiUrl}/users`, { params: { ids: missing.join(',') } })
      .pipe(
        tap(profiles => profiles.forEach(p => this.userCache.set(p.id, of(p).pipe(shareReplay(1))))),
        shareReplay(1),
      );

    return cached.length
      ? forkJoin([fetched$, ...cached.map(id => this.getUser(id))]).pipe(
          map(([fresh, ...rest]) => [...fresh, ...rest]))
      : fetched$;
  }

  /**
   * Another user's display timezone, for showing their local time in a DM header.
   * @param userId The user to look up.
   * @returns Their IANA zone id, or null when they follow their browser (so nothing is shown).
   */
  getUserTimezone(userId: string): Observable<string | null> {
    return this.http
      .get<{ userId: string; timeZone: string | null }>(`${this.apiUrl}/users/${userId}/timezone`)
      .pipe(map(r => r.timeZone), catchError(() => of(null)));
  }

  /** Gets the caller's repository/workspace memberships. @returns Observable of memberships. */
  getMyMemberships(): Observable<UserMemberships> {
    return this.http.get<UserMemberships>(`${this.apiUrl}/me/memberships`);
  }

  /**
   * Gets the caller's display preferences, as stored in DASHBOARD.
   * @returns Observable of the flat key → value map; empty on failure so callers fall back to defaults.
   * @remarks
   * DASHBOARD owns these settings — HUB only reads them, through dashboard-gateway (Redis-cached and
   * invalidated by `DirectoryEntryChanged`). Read-only on purpose: one source of truth means the user
   * sets their timezone once instead of keeping two copies in step.
   */
  getMySettings(): Observable<Record<string, string | null>> {
    return this.http
      .get<{ values: Record<string, string | null> }>(`${this.apiUrl}/me/settings`)
      .pipe(
        map(r => r.values ?? {}),
        catchError(() => of({} as Record<string, string | null>)),
      );
  }

  /**
   * Lists all member profiles for a workspace (repository).
   * Uses the HUB dashboard-gateway which caches the result for 5 minutes.
   * @param workspaceId The workspace (repository) id.
   * @returns Observable of member profiles.
   */
  listWorkspaceMembers(workspaceId: string): Observable<DirectoryUser[]> {
    return this.http.get<DirectoryUser[]>(`${this.apiUrl}/workspaces/${workspaceId}/members`);
  }

  /** Gets a work item's context for linking a discussion thread. @param id Work item id. */
  getWorkItem(id: string): Observable<WorkItemContext | null> {
    return this.http.get<WorkItemContext | null>(`${this.apiUrl}/work-items/${id}`);
  }

  /**
   * Gets a work item's context by its human key (e.g. "EPOCHSPACE-142"), for unfurling a pasted link.
   * Returns null on 404/error without a toast — a bad or inaccessible key just doesn't render a card.
   * @param key Work item key.
   * @returns Observable of the context, or null.
   */
  getWorkItemByKey(key: string): Observable<WorkItemContext | null> {
    return this.http
      .get<WorkItemContext>(`${this.apiUrl}/work-items/by-key/${encodeURIComponent(key)}`, { context: skipErrorToast() })
      .pipe(catchError(() => of(null)));
  }

  /** Empty-safe helper returning of(null) for missing ids. @param id Optional id. */
  getUserOrNull(id: string | null): Observable<DirectoryUser | null> {
    return id ? this.getUser(id) : of(null);
  }
}
