import { computed, inject, Injectable, signal } from '@angular/core';
import { DirectoryService } from './directory.service';
import {
  browserTimezone, formatAllDayInZone, formatDateOrdered, formatInstantInZone, resolveZone,
  timezoneLabel, TIMEZONE_SETTING_KEY,
} from '../utils/timezone.util';
import { UserSettingsService } from './user-settings.service';

/**
 * Holds the viewer's display timezone, read from DASHBOARD's `ui.timezone` setting.
 *
 * @remarks
 * Read-only by design. DASHBOARD owns user preferences — it is the identity provider, and timezone is a
 * property of the person, not of the chat feature. Keeping a second copy in HUB would mean the user
 * setting it twice and the two drifting apart. HUB reads it through dashboard-gateway, which caches in
 * Redis and invalidates on `DirectoryEntryChanged`, so a change in DASHBOARD shows up here promptly.
 *
 * Until the setting loads, the browser's own zone is used — right for most people and never worse than
 * showing raw UTC.
 */
@Injectable({ providedIn: 'root' })
export class DisplayTimezoneService {
  private readonly directory = inject(DirectoryService);
  private readonly settings  = inject(UserSettingsService);

  /** The raw stored setting value; null until loaded or when unset. */
  private readonly stored = signal<string | null>(null);

  /** True once the settings fetch has completed (successfully or not). */
  readonly loaded = signal(false);

  /** The zone id actually used for formatting — the setting, or the browser's zone. */
  readonly zone = computed(() => resolveZone(this.stored()));

  /** Label for display, e.g. `"Asia/Ho Chi Minh (UTC+07:00)"`. */
  readonly label = computed(() => timezoneLabel(this.zone()));

  /** True when the zone comes from the browser rather than an explicit setting. */
  readonly isFollowingBrowser = computed(() => !(this.stored() ?? '').trim());

  /**
   * True when an explicit setting disagrees with the device's own zone — worth surfacing, since the
   * user may be travelling and wondering why times look shifted.
   */
  readonly differsFromBrowser = computed(() =>
    !this.isFollowingBrowser() && this.zone() !== browserTimezone());

  /** The device's own zone, for the "you are actually here" hint. */
  readonly browserZone = browserTimezone();

  /**
   * Loads the setting from DASHBOARD. Safe to call more than once; later calls refresh it.
   * @returns Nothing — the signals update when the response arrives.
   */
  load(): void {
    this.directory.getMySettings().subscribe(values => {
      this.stored.set(values[TIMEZONE_SETTING_KEY] ?? null);
      this.loaded.set(true);
    });
  }

  /**
   * Formats a UTC instant in the viewer's zone.
   * @param utcIso UTC ISO string from the backend.
   * @returns A localised date-time string.
   */
  formatInstant(utcIso: string | null | undefined): string {
    const { hourCycle, dateFormat } = this.settings.display();
    // Every time in the app comes through here, so the user's clock/date choice applies everywhere
    // (spec 12.6) without each caller knowing about it.
    if (dateFormat !== 'auto' && utcIso) {
      const d = new Date(utcIso);
      if (!Number.isNaN(d.getTime())) {
        const date = formatDateOrdered(d, this.zone(), dateFormat);
        const time = formatInstantInZone(utcIso, this.zone(), { hourCycle, dateFormat: 'auto' })
          .split(', ').pop() ?? '';
        return `${date}, ${time}`;
      }
    }
    return formatInstantInZone(utcIso, this.zone(), { hourCycle, dateFormat });
  }

  /**
   * Formats just the clock part of an instant, for places that already show the date.
   * @param utcIso UTC ISO string.
   * @returns e.g. "14:30" or "2:30 PM".
   */
  formatTime(utcIso: string | null | undefined): string {
    if (!utcIso) return '';
    const d = new Date(utcIso);
    if (Number.isNaN(d.getTime())) return '';
    const hc = this.settings.display().hourCycle;
    const hour12 = hc === 'h12' ? true : hc === 'h23' ? false : undefined;
    try {
      return new Intl.DateTimeFormat(undefined, {
        timeZone: this.zone(), hour: '2-digit', minute: '2-digit', hour12,
      }).format(d);
    } catch {
      return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hour12 }).format(d);
    }
  }

  /**
   * Formats a whole-day value without shifting it between zones.
   * @param utcIso UTC ISO string stored at UTC midnight.
   * @returns A localised date-only string.
   */
  formatAllDay(utcIso: string | null | undefined): string {
    return formatAllDayInZone(utcIso);
  }
}
