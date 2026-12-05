import { TestBed } from '@angular/core/testing';
import { UserSettingsService } from './user-settings.service';
import { RealtimeService } from './realtime.service';
import { NotificationType } from '../models/notification.model';

/**
 * Covers the CF-9 notification rules: "turn off until…" (mutedUntil), and "only when mentioned" — the one
 * exception that still notifies while muted. shouldNotify is the gate the shell uses for sound + badge.
 */
describe('UserSettingsService notifications', () => {
  let service: UserSettingsService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        // Realtime is only used to sync presence; a stub keeps the service isolated.
        { provide: RealtimeService, useValue: { connectionState: () => 'disconnected', setStatus: () => Promise.resolve() } },
      ],
    });
    service = TestBed.inject(UserSettingsService);
  });

  it('notifies normally when nothing is muted', () => {
    expect(service.muted()).toBeFalse();
    expect(service.shouldNotify(false)).toBeTrue();
    expect(service.shouldNotify(true)).toBeTrue();
  });

  describe('turn off until…', () => {
    it('mutes for a preset duration and reports the pause as active', () => {
      service.muteFor('1h');
      expect(service.mutedUntilActive()).toBeTrue();
      expect(service.muted()).toBeTrue();
      expect(service.shouldNotify(false)).toBeFalse();
    });

    it('unmute clears the pause', () => {
      service.muteFor('4h');
      service.unmute();
      expect(service.mutedUntilActive()).toBeFalse();
      expect(service.muted()).toBeFalse();
    });

    it('persists the mute to storage so a fresh load stays paused', () => {
      service.muteFor('forever');
      // loadPrefs reads this key on construction, so a reload would come back muted.
      expect(JSON.parse(localStorage.getItem('hub.notifPrefs')!).mutedUntilMs).toBeGreaterThan(Date.now());
    });
  });

  describe('only when mentioned', () => {
    beforeEach(() => service.muteFor('1h')); // muted

    it('stays silent for a non-mention while muted', () => {
      service.setOnlyWhenMentioned(true);
      expect(service.shouldNotify(false)).toBeFalse();
    });

    it('still notifies a mention while muted when the option is on', () => {
      service.setOnlyWhenMentioned(true);
      // The whole point of CF-9: muted everything, but an @mention still breaks through.
      expect(service.shouldNotify(true)).toBeTrue();
    });

    it('silences even mentions when the option is off', () => {
      service.setOnlyWhenMentioned(false);
      expect(service.shouldNotify(true)).toBeFalse();
    });
  });

  describe('shouldSurfaceNotification (panel + badge gate)', () => {
    it('surfaces everything when not muted', () => {
      expect(service.shouldSurfaceNotification(NotificationType.System)).toBeTrue();
      expect(service.shouldSurfaceNotification(NotificationType.Mention)).toBeTrue();
    });

    it('drops a non-mention notification while muted (the reported bug: config off must silence)', () => {
      service.muteFor('1h');
      service.setOnlyWhenMentioned(false);
      expect(service.shouldSurfaceNotification(NotificationType.System)).toBeFalse();
      // Option off → even mentions silent.
      expect(service.shouldSurfaceNotification(NotificationType.Mention)).toBeFalse();
    });

    it('lets a mention/DM through while muted only when the option is on', () => {
      service.muteFor('1h');
      service.setOnlyWhenMentioned(true);
      expect(service.shouldSurfaceNotification(NotificationType.Mention)).toBeTrue();
      expect(service.shouldSurfaceNotification(NotificationType.DirectMessage)).toBeTrue();
      expect(service.shouldSurfaceNotification(NotificationType.System)).toBeFalse();
    });

    it('never silences a meeting reminder, however hard the user muted', () => {
      service.muteFor('1h');
      service.setOnlyWhenMentioned(false);

      // Muting is "stop interrupting me with messages", not "let me miss my meetings".
      expect(service.shouldSurfaceNotification(NotificationType.EventReminder)).toBeTrue();
    });
  });

  /**
   * Quiet hours now carry a day list. The combination that can silently misfire is a window that
   * wraps past midnight: at 01:00 on Saturday a "Friday 22:00-08:00" window is still the Friday
   * one, so keying off today's weekday would wrongly let the notification through.
   */
  describe('quiet-hours days', () => {
    /** Freezes the clock at a given weekday and time. @param day 0=Sun. */
    const at = (day: number, hour: number, minute = 0) => {
      // 2026-11-22 is a Sunday, so adding `day` lands on that weekday.
      const d = new Date(2026, 10, 22 + day, hour, minute, 0);
      jasmine.clock().mockDate(d);
      // muted() is a computed keyed off the service's minute timer, so moving the clock alone
      // leaves the cached value in place. Run the real interval, as a minute passing would.
      jasmine.clock().tick(60_000);
      return d;
    };

    // Installed before the service is built, so its minute timer is the mocked one and tick()
    // actually fires it — muted() is a computed that only re-evaluates when that timer ticks.
    beforeEach(() => {
      jasmine.clock().uninstall();
      jasmine.clock().install();
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          { provide: RealtimeService, useValue: { connectionState: () => 'disconnected', setStatus: () => Promise.resolve() } },
        ],
      });
      service = TestBed.inject(UserSettingsService);
    });
    afterEach(() => jasmine.clock().uninstall());

    it('applies every day when no day list is set', () => {
      service.setQuietHours({ enabled: true, start: '22:00', end: '23:00' });
      at(3, 22, 30); // Wednesday
      expect(service.muted()).toBeTrue();
      at(6, 22, 30); // Saturday
      expect(service.muted()).toBeTrue();
    });

    it('stays silent only on the chosen days', () => {
      service.setQuietHours({ enabled: true, start: '22:00', end: '23:00', days: [1] }); // Mon
      at(1, 22, 30);
      expect(service.muted()).toBeTrue();
      at(2, 22, 30);
      expect(service.muted()).toBeFalse();
    });

    it('keeps a wrapping window on the day it started, past midnight', () => {
      // Friday 22:00 -> Saturday 08:00, scheduled for Friday only.
      service.setQuietHours({ enabled: true, start: '22:00', end: '08:00', days: [5] });

      at(5, 23, 0);  // Friday night — inside
      expect(service.muted()).toBeTrue();

      at(6, 1, 0);   // Saturday 01:00 — still the Friday window
      expect(service.muted()).toBeTrue();

      at(6, 23, 0);  // Saturday night — a different day, not scheduled
      expect(service.muted()).toBeFalse();
    });

    it('does not mute outside the window even on a scheduled day', () => {
      service.setQuietHours({ enabled: true, start: '22:00', end: '23:00', days: [3] });
      at(3, 12, 0);
      expect(service.muted()).toBeFalse();
    });
  });

  /** The pause chips show the end time before the user commits, so it must match what muteFor does. */
  describe('pause preview', () => {
    it('reports the same instant the preset would actually set', () => {
      const preview = service.muteUntilFor('1h');
      service.muteFor('1h');
      // Same calculation, a tick apart — a second of slack covers the gap.
      expect(Math.abs(service.prefs().mutedUntilMs - preview)).toBeLessThan(1000);
    });

    it('puts "until tomorrow" at 08:00 the next day, not 24 hours out', () => {
      const until = new Date(service.muteUntilFor('tomorrow'));
      expect(until.getHours()).toBe(8);
      expect(until.getDate()).toBe(new Date().getDate() + 1);
    });

    it('orders the presets as increasing end times', () => {
      expect(service.muteUntilFor('30m')).toBeLessThan(service.muteUntilFor('1h'));
      expect(service.muteUntilFor('1h')).toBeLessThan(service.muteUntilFor('4h'));
    });
  });

  /** Per-device display settings must survive a reload but never reach the server. */
  describe('display preferences', () => {
    it('defaults to following the device for motion and locale', () => {
      expect(service.display().reduceMotion).toBeNull();
      expect(service.display().hourCycle).toBe('auto');
      expect(service.display().dateFormat).toBe('auto');
    });

    it('persists a change to localStorage', () => {
      service.setDisplay({ textSize: 18, density: 'compact' });
      const saved = JSON.parse(localStorage.getItem('hub.displayPrefs')!);
      expect(saved.textSize).toBe(18);
      expect(saved.density).toBe('compact');
    });

    it('pushes the size and density onto the document so CSS can read them', () => {
      service.setDisplay({ textSize: 14, density: 'compact' });
      expect(document.documentElement.style.getPropertyValue('--msg-font-size')).toBe('14px');
      expect(document.documentElement.dataset['density']).toBe('compact');
    });

    it('leaves the motion attribute off while following the device', () => {
      service.setDisplay({ reduceMotion: true });
      expect(document.documentElement.dataset['reduceMotion']).toBe('reduce');
      service.setDisplay({ reduceMotion: null });
      expect(document.documentElement.dataset['reduceMotion']).toBeUndefined();
    });

    it('falls back to defaults when the stored value is malformed', () => {
      localStorage.setItem('hub.displayPrefs', '{ not json');
      const fresh = TestBed.inject(UserSettingsService);
      expect(fresh.display().textSize).toBe(16);
    });
  });
});
