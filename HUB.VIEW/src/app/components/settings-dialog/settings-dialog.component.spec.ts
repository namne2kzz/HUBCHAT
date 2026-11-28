import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ConfigService } from '../../core/services/config.service';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { SettingsDialogComponent } from './settings-dialog.component';
import { UserSettingsService } from '../../services/user-settings.service';
import { ThemeService } from '../../core/services/theme.service';

/**
 * Covers the settings dialog that holds everything the sidebar no longer shows: it closes on
 * Escape, and each pane renders and writes the setting it owns.
 */
describe('SettingsDialogComponent', () => {
  let fixture: ComponentFixture<SettingsDialogComponent>;
  let component: SettingsDialogComponent;
  let settings: UserSettingsService;

  /** Reaches the protected members the template drives. */
  const inner = () => component as unknown as {
    setTab(tab: 'status' | 'notifications' | 'appearance' | 'time' | 'about'): void;
    toggleQuietDay(day: number): void;
    isQuietDay(day: number): boolean;
    onQuietTime(field: 'start' | 'end', event: Event): void;
    formatPreview: () => string;
    permissionBlocked: () => boolean;
    permission: { set(v: NotificationPermission | 'unsupported'): void };
  };

  const text = () => ((fixture.nativeElement as HTMLElement).textContent ?? '');

  beforeEach(() => {
    localStorage.clear();
    // UserSettingsService reaches RealtimeService -> AuthService -> HttpClient.
    TestBed.configureTestingModule({
      imports: [SettingsDialogComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        // The dialog reads dashboardUrl for its cross-app link; without a stub the real
        // service has no loaded config and every test in this file dies in the constructor.
        { provide: ConfigService, useValue: { apiBaseUrl: '', hubUrl: '', dashboardUrl: '' } },
      ],
    });
    fixture = TestBed.createComponent(SettingsDialogComponent);
    component = fixture.componentInstance;
    settings = TestBed.inject(UserSettingsService);
    fixture.detectChanges();
  });

  afterEach(() => localStorage.clear());

  it('closes on Escape', () => {
    // Real keydown, not a call to the handler: the point is the @HostListener binding.
    let closed = 0;
    component.closed.subscribe(() => closed++);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();

    expect(closed).toBe(1);
  });

  it('closes when the backdrop is clicked', () => {
    let closed = 0;
    component.closed.subscribe(() => closed++);

    (fixture.nativeElement.querySelector('.sd-backdrop') as HTMLElement).click();
    fixture.detectChanges();

    expect(closed).toBe(1);
  });

  it('opens on Notifications, the pane people come here for', () => {
    expect(text()).toContain('Quiet hours');
    expect(text()).toContain('Pause notifications');
  });

  it('names the mention exception as an exception, not a filter', () => {
    // "Only notify for @mentions" read as a filter; it is the one thing that gets through.
    expect(text()).toContain('Let @mentions through');
    expect(text()).not.toContain('Only notify for');
  });

  describe('notification permission banner', () => {
    it('stays hidden when the browser already granted permission', () => {
      inner().permission.set('granted');
      fixture.detectChanges();
      expect(inner().permissionBlocked()).toBeFalse();
      expect(fixture.nativeElement.querySelector('.sd-banner')).toBeNull();
    });

    it('stays hidden where the Notification API does not exist', () => {
      inner().permission.set('unsupported');
      fixture.detectChanges();
      expect(inner().permissionBlocked()).toBeFalse();
    });

    it('appears with an Allow action while permission is merely unasked', () => {
      inner().permission.set('default');
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.sd-banner')).not.toBeNull();
      expect(fixture.nativeElement.querySelector('.sd-banner-btn')?.textContent).toContain('Allow');
    });

    it('drops the Allow action once the browser has denied it, since asking again cannot work', () => {
      inner().permission.set('denied');
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.sd-banner')).not.toBeNull();
      expect(fixture.nativeElement.querySelector('.sd-banner-btn')).toBeNull();
    });
  });

  describe('quiet-hours days', () => {
    it('treats an unset day list as every day', () => {
      expect(inner().isQuietDay(0)).toBeTrue();
      expect(inner().isQuietDay(3)).toBeTrue();
    });

    it('drops a day when it is switched off', () => {
      inner().toggleQuietDay(0);
      expect(inner().isQuietDay(0)).toBeFalse();
      expect(inner().isQuietDay(1)).toBeTrue();
    });

    it('refuses to clear the last day, which would silently mean "every day"', () => {
      // Leave only Monday, then try to remove it.
      settings.setQuietHours({ days: [1] });
      inner().toggleQuietDay(1);
      expect(settings.quietHours().days).toEqual([1]);
    });
  });

  describe('quiet-hours times', () => {
    /** Builds the blur/change event the template hands the handler. */
    const typeInto = (field: 'start' | 'end', value: string) => {
      const el = document.createElement('input');
      el.value = value;
      inner().onQuietTime(field, { target: el } as unknown as Event);
      return el;
    };

    it('accepts a 24-hour time as typed', () => {
      typeInto('start', '22:00');
      expect(settings.quietHours().start).toBe('22:00');
    });

    it('expands shorthand to HH:mm, in the field as well as the setting', () => {
      const el = typeInto('start', '930');
      expect(settings.quietHours().start).toBe('09:30');
      expect(el.value).toBe('09:30');
    });

    it('restores the saved time when the input cannot be read', () => {
      settings.setQuietHours({ start: '22:00' });
      // Clamping 25:00 to 23:00 would move a setting the user never asked for.
      const el = typeInto('start', '25:00');
      expect(settings.quietHours().start).toBe('22:00');
      expect(el.value).toBe('22:00');
    });
  });

  describe('appearance', () => {
    it('offers System alongside Light and Dark', () => {
      inner().setTab('appearance');
      fixture.detectChanges();
      const cards = Array.from(fixture.nativeElement.querySelectorAll('.theme-card')) as HTMLElement[];
      expect(cards.length).toBe(3);
      expect(cards.map(c => c.textContent?.trim())).toEqual(['System', 'Light', 'Dark']);
    });

    it('marks exactly one theme card as chosen, and follows a click', () => {
      inner().setTab('appearance');
      fixture.detectChanges();
      const cards = Array.from(fixture.nativeElement.querySelectorAll('.theme-card')) as HTMLButtonElement[];
      const selected = () => cards.filter(c => c.classList.contains('is-selected')).length;
      expect(selected()).toBe(1);

      const other = cards.find(c => !c.classList.contains('is-selected'))!;
      other.click();
      fixture.detectChanges();

      expect(other.classList).toContain('is-selected');
      expect(selected()).toBe(1);
    });

    it('persists the chosen text size for this device', () => {
      inner().setTab('appearance');
      settings.setDisplay({ textSize: 18 });
      expect(settings.display().textSize).toBe(18);
      // A fresh service on the same device must come back with it.
      expect(JSON.parse(localStorage.getItem('hub.displayPrefs')!).textSize).toBe(18);
    });

    it('starts out following the device for reduced motion, rather than guessing', () => {
      expect(settings.display().reduceMotion).toBeNull();
    });
  });

  describe('time & date', () => {
    it('previews the chosen format rather than only naming it', () => {
      inner().setTab('time');
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.sd-preview-value')?.textContent?.trim()).toBeTruthy();
    });

    it('re-renders the preview when the clock format changes', () => {
      inner().setTab('time');
      settings.setDisplay({ hourCycle: 'h23' });
      fixture.detectChanges();
      const h23 = inner().formatPreview();

      settings.setDisplay({ hourCycle: 'h12' });
      fixture.detectChanges();
      const h12 = inner().formatPreview();

      // A 12-hour clock carries an AM/PM marker a 24-hour one never does.
      expect(h12).not.toBe(h23);
      expect(/AM|PM/i.test(h12)).toBeTrue();
    });
  });

  it('shows connection details on the About pane', () => {
    inner().setTab('about');
    fixture.detectChanges();
    expect(text()).toContain('Connection');
    expect(text()).toContain('SignalR');
  });

  it('uses the theme service default of following the OS', () => {
    expect(TestBed.inject(ThemeService).choice()).toBe('system');
  });
});
