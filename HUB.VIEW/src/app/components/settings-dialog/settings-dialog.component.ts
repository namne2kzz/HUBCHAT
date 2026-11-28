import { normaliseTimeInput } from '../../utils/calendar-date.util';
import {
  AfterViewInit, ChangeDetectionStrategy, Component, DestroyRef, ElementRef, viewChild, computed, HostListener, OnInit, inject, input, output, signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { UserSettingsService } from '../../services/user-settings.service';
import { RealtimeService } from '../../services/realtime.service';
import { PresenceService } from '../../services/presence.service';
import { AuthService } from '../../services/auth.service';
import { Accent, ThemeChoice, ThemeService } from '../../core/services/theme.service';
import { ConfigService } from '../../core/services/config.service';
import { DisplayTimezoneService } from '../../services/display-timezone.service';
import { AppDropdownComponent } from '../app-dropdown/app-dropdown.component';
import { DropdownOption } from '../../models/dropdown.model';
import {
  DateFormat, Density, HourCycle, MuteDuration, NotificationLevel, TextSize,
} from '../../models/user-settings.model';

/** The panes the settings dialog is divided into. */
export type SettingsTab = 'status' | 'notifications' | 'appearance' | 'time' | 'about';

/**
 * Tab order and labels, rendered as the dialog's left rail, grouped by what the setting is
 * about: who you are, how the app behaves, and the app itself. A flat list of five gave no
 * clue that Status is personal while the rest are preferences.
 */
const SETTINGS_TABS: ReadonlyArray<{ group: string; items: ReadonlyArray<{ id: SettingsTab; label: string }> }> = [
  { group: 'You',         items: [{ id: 'status', label: 'Status' }] },
  { group: 'Preferences', items: [
    { id: 'notifications', label: 'Notifications' },
    { id: 'appearance',    label: 'Appearance' },
    { id: 'time',          label: 'Time & date' },
  ] },
  { group: 'App',         items: [{ id: 'about', label: 'About' }] },
];

/** A ready-made status a user can pick with one tap. */
interface StatusPreset { emoji: string; text: string; /** minutes until auto-clear, or null */ clearAfterMin: number | null; }

/** Quiet-hours day chips, in the order a week reads. `Date.getDay()` numbers. */
const WEEKDAYS: ReadonlyArray<{ day: number; label: string; name: string }> = [
  { day: 1, label: 'M', name: 'Monday' },    { day: 2, label: 'T', name: 'Tuesday' },
  { day: 3, label: 'W', name: 'Wednesday' }, { day: 4, label: 'T', name: 'Thursday' },
  { day: 5, label: 'F', name: 'Friday' },    { day: 6, label: 'S', name: 'Saturday' },
  { day: 0, label: 'S', name: 'Sunday' },
];

/** Pause presets offered as chips, each showing when it would end. */
const PAUSE_PRESETS: ReadonlyArray<{ id: MuteDuration; label: string }> = [
  { id: '30m',      label: '30 min' },
  { id: '1h',       label: '1 hour' },
  { id: '4h',       label: '4 hours' },
  { id: 'tomorrow', label: 'Until tomorrow' },
];

/**
 * All of the app's settings in one dialog, opened from "More settings" in the Settings tab.
 * The sidebar keeps only presence and sign-out: it is a 260px column and settings keep being
 * added, so the full list no longer fits there.
 *
 * @remarks
 * Split into tabs rather than one long scroll: the single column had already grown past a screen,
 * so a setting's position shifted every time another was added and nothing was findable without
 * scrolling the whole list. Each pane now holds one subject and fits without scrolling.
 */
@Component({
  selector: 'app-settings-dialog',
  standalone: true,
  imports: [DatePipe, AppDropdownComponent],
  templateUrl: './settings-dialog.component.html',
  styleUrl: './settings-dialog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SettingsDialogComponent implements OnInit, AfterViewInit {
  protected readonly settings = inject(UserSettingsService);
  protected readonly realtime = inject(RealtimeService);
  protected readonly theme    = inject(ThemeService);
  protected readonly tz       = inject(DisplayTimezoneService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly config     = inject(ConfigService);
  private readonly presence   = inject(PresenceService);
  private readonly auth       = inject(AuthService);

  readonly close = output<void>();

  /** The tabs shown in the left rail. */
  // ── Tab strip scrolling (mobile) ─────────────────────────────────────────
  /** The scrollable tab strip; only overflows at phone widths. */
  private readonly tabStrip = viewChild<ElementRef<HTMLElement>>('tabStrip');

  /** True when the tabs do not all fit, so the arrows are worth showing. */
  protected readonly tabsOverflow = signal(false);
  /** True when the strip is scrolled fully left. */
  protected readonly tabsAtStart = signal(true);
  /** True when the strip is scrolled fully right. */
  protected readonly tabsAtEnd = signal(false);

  /**
   * Scrolls the tab strip by roughly two tabs.
   * @param direction -1 for left, 1 for right.
   */
  protected scrollTabs(direction: -1 | 1): void {
    const el = this.tabStrip()?.nativeElement;
    if (!el) return;
    el.scrollBy({ left: direction * Math.max(120, el.clientWidth * 0.6), behavior: 'smooth' });
  }

  /** Recomputes which arrows apply after the strip scrolls or resizes. */
  protected onTabScroll(): void {
    const el = this.tabStrip()?.nativeElement;
    if (!el) return;
    // 1px of slack: fractional widths otherwise leave an arrow enabled at the end.
    const max = el.scrollWidth - el.clientWidth;
    this.tabsOverflow.set(max > 1);
    this.tabsAtStart.set(el.scrollLeft <= 1);
    this.tabsAtEnd.set(el.scrollLeft >= max - 1);
  }

  ngAfterViewInit(): void {
    this.onTabScroll();
    const el = this.tabStrip()?.nativeElement;
    if (!el) return;
    const ro = new ResizeObserver(() => this.onTabScroll());
    ro.observe(el);
    this.destroyRef.onDestroy(() => ro.disconnect());
  }

  protected readonly tabs = SETTINGS_TABS;
  /** Day chips for the quiet-hours schedule. */
  protected readonly weekdays = WEEKDAYS;
  /** Quick pause durations. */
  protected readonly pausePresets = PAUSE_PRESETS;

  /** Text-size steps offered in Appearance, with the label each one carries. */
  protected readonly textSizes: ReadonlyArray<{ value: TextSize; label: string }> = [
    { value: 14, label: 'Small' }, { value: 16, label: 'Default' }, { value: 18, label: 'Large' },
  ];

  /** Pane to open on. The avatar menu names one per row (Notifications/Appearance/Time & date/About). */
  readonly initialTab = input<SettingsTab>('notifications');

  /** Which pane is open. Notifications first — it is what people come here to change. */
  protected readonly activeTab = signal<SettingsTab>('notifications');

  /** Deep link to where the timezone is actually editable — DASHBOARD owns user preferences. */
  protected readonly dashboardSettingsUrl = `${this.config.dashboardUrl}/nexus/settings/general`;

  /** Browser notification permission, re-read after a prompt so the banner can disappear. */
  protected readonly permission = signal<NotificationPermission | 'unsupported'>(this.readPermission());

  /** True while the browser is blocking notifications, which is what the banner is for. */
  protected readonly permissionBlocked = computed(() => {
    const p = this.permission();
    return p !== 'granted' && p !== 'unsupported';
  });

  /** A live preview of the chosen clock/date format, so the effect is visible before leaving. */
  protected readonly formatPreview = computed(() => {
    this.settings.display(); // re-runs whenever the format changes
    return this.tz.formatInstant(new Date().toISOString());
  });


  // ── Status (spec page 10, note 2) ─────────────────────────────────────────
  /** Longest status message the server accepts. */
  protected readonly MAX_STATUS_LEN = 100;

  protected readonly statusEmoji = signal('💬');
  protected readonly statusText  = signal('');
  protected readonly clearAfterMin = signal<number | null>(60);
  protected readonly savingStatus = signal(false);

  /** A short palette of common status emojis; the input also accepts the OS picker. */
  protected readonly emojiPalette = ['💬', '📅', '🏠', '🍔', '🤒', '🌴', '🚌', '🎧', '🧠', '☕', '🔕', '✈️'];

  protected readonly statusPresets: ReadonlyArray<StatusPreset> = [
    { emoji: '📅', text: 'In a meeting',     clearAfterMin: 60 },
    { emoji: '🚌', text: 'Commuting',        clearAfterMin: 30 },
    { emoji: '🤒', text: 'Out sick',         clearAfterMin: null },
    { emoji: '🌴', text: 'Vacationing',      clearAfterMin: null },
    { emoji: '🏠', text: 'Working remotely', clearAfterMin: null },
    { emoji: '🍔', text: 'Lunch',            clearAfterMin: 30 },
  ];

  /** Auto-clear choices; negative values are sentinels resolved by {@link resolveExpiry}. */
  protected readonly clearOptions: ReadonlyArray<DropdownOption> = [
    { label: "Don't clear", value: null },
    { label: '30 minutes',  value: 30 },
    { label: '1 hour',      value: 60 },
    { label: '4 hours',     value: 240 },
    { label: 'Today',       value: -1 },   // sentinel: until end of today
    { label: 'This week',   value: -2 },   // sentinel: until end of this week (Sun)
  ];

  /** A status needs at least an emoji or a word before it can be saved. */
  protected readonly canSaveStatus = computed(
    () => this.statusText().trim().length > 0 || this.statusEmoji().trim().length > 0);

  /** Keeps the single leading emoji — a status carries one. @param e The input event. */
  protected onEmojiInput(e: Event): void {
    const v = (e.target as HTMLInputElement).value.trim();
    this.statusEmoji.set([...v][0] ?? '');
  }

  /** Updates the status message. @param e The input event. */
  protected onStatusTextInput(e: Event): void {
    this.statusText.set((e.target as HTMLInputElement).value.slice(0, this.MAX_STATUS_LEN));
  }

  /** Fills the fields from a one-tap suggestion. @param p The preset chosen. */
  protected applyPreset(p: StatusPreset): void {
    this.statusEmoji.set(p.emoji);
    this.statusText.set(p.text);
    this.clearAfterMin.set(p.clearAfterMin);
  }

  /** Resolves the chosen "clear after" option to an absolute Date (or null). */
  private resolveExpiry(): Date | null {
    const m = this.clearAfterMin();
    if (m === null) return null;
    const now = new Date();
    if (m === -1) { const d = new Date(now); d.setHours(23, 59, 59, 0); return d; }
    if (m === -2) {
      const d = new Date(now);
      const daysToSunday = (7 - d.getDay()) % 7; // 0 = Sunday
      d.setDate(d.getDate() + daysToSunday);
      d.setHours(23, 59, 59, 0);
      return d;
    }
    return new Date(now.getTime() + m * 60_000);
  }

  /** Saves the custom status. */
  protected async saveStatus(): Promise<void> {
    if (this.savingStatus() || !this.canSaveStatus()) return;
    this.savingStatus.set(true);
    try {
      await this.presence.setCustomStatus(
        this.statusEmoji().trim(), this.statusText().trim(), this.resolveExpiry());
    } finally {
      this.savingStatus.set(false);
    }
  }

  /** Clears the custom status. */
  protected async clearStatus(): Promise<void> {
    this.savingStatus.set(true);
    try {
      await this.presence.setCustomStatus('', '', null);
      this.statusEmoji.set('💬');
      this.statusText.set('');
    } finally {
      this.savingStatus.set(false);
    }
  }

  /** Prefills the status fields from whatever is already set. */
  private loadStatus(): void {
    const id = this.auth.currentUser()?.id;
    if (!id) return;
    const existing = this.presence.getCustomStatus(id);
    if (!existing) return;
    if (existing.emoji) this.statusEmoji.set(existing.emoji);
    this.statusText.set(existing.text);
    this.clearAfterMin.set(null); // keep the existing expiry unless the user changes it
  }

  /** Switches pane. @param tab Target tab. */
  protected setTab(tab: SettingsTab): void {
    this.activeTab.set(tab);
  }

  /** Refreshes the timezone setting when the dialog opens, in case it changed in DASHBOARD. */
  ngOnInit(): void {
    this.activeTab.set(this.initialTab());
    this.tz.load();
    this.loadStatus();
  }

  // ── Notifications ─────────────────────────────────────────────────────────

  /** Current permission state, or 'unsupported' where the API does not exist. */
  private readPermission(): NotificationPermission | 'unsupported' {
    return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
  }

  /** Asks the browser for notification permission and refreshes the banner. */
  protected async requestPermission(): Promise<void> {
    if (typeof Notification === 'undefined') return;
    try { await Notification.requestPermission(); } catch { /* dismissed */ }
    this.permission.set(this.readPermission());
  }

  /** Sets the global default notification level. @param level The level. */
  protected setLevel(level: NotificationLevel): void {
    this.settings.setNotificationLevel(level);
  }

  /** Toggles the quiet-hours schedule on/off. @param event Checkbox change event. */
  protected onQuietToggle(event: Event): void {
    this.settings.setQuietHours({ enabled: (event.target as HTMLInputElement).checked });
  }

  /**
   * Updates a quiet-hours boundary time.
   * @param field Which end of the window.
   * @param event Change or blur event from the time field.
   */
  protected onQuietTime(field: 'start' | 'end', event: Event): void {
    // Read the field, not the stored value: a half-typed "930" never reaches the service, so
    // asking the service would hand back the old time and leave the junk in the box.
    const el = event.target as HTMLInputElement;
    const time = normaliseTimeInput(el.value);
    // Unreadable input restores what is saved rather than clamping to something never asked for.
    if (!time) { el.value = this.settings.quietHours()[field]; return; }
    el.value = time;
    this.settings.setQuietHours({ [field]: time });
  }

  /** True when quiet hours apply on a given weekday. @param day `Date.getDay()` number. */
  protected isQuietDay(day: number): boolean {
    const days = this.settings.quietHours().days;
    return !days?.length || days.includes(day);
  }

  /**
   * Adds or removes a day from the quiet-hours schedule. Clearing the last day would silently mean
   * "every day", so the last one cannot be switched off.
   * @param day `Date.getDay()` number.
   */
  protected toggleQuietDay(day: number): void {
    const current = this.settings.quietHours().days ?? WEEKDAYS.map(w => w.day);
    const next = current.includes(day) ? current.filter(d => d !== day) : [...current, day];
    if (next.length === 0) return;
    this.settings.setQuietHours({ days: next });
  }

  /** Toggles "let @mentions through" while muted. @param event Checkbox event. */
  protected onOnlyMentionedToggle(event: Event): void {
    this.settings.setOnlyWhenMentioned((event.target as HTMLInputElement).checked);
  }

  // ── Appearance ────────────────────────────────────────────────────────────

  /** Applies a theme choice. @param choice 'system', 'light' or 'dark'. */
  /**
   * Switches the accent hue. Independent of light/dark, so the surfaces do not change.
   * @param accent The hue to apply.
   */
  protected setAccent(accent: Accent): void {
    this.theme.setAccent(accent);
  }

  protected setTheme(choice: ThemeChoice): void {
    this.theme.set(choice);
  }

  /** Sets the message text size. @param size Size in px. */
  protected setTextSize(size: TextSize): void {
    this.settings.setDisplay({ textSize: size });
  }

  /** Sets row density. @param density The preset. */
  protected setDensity(density: Density): void {
    this.settings.setDisplay({ density });
  }

  /** Overrides (or releases) the reduced-motion preference. @param event Checkbox event. */
  protected onReduceMotion(event: Event): void {
    this.settings.setDisplay({ reduceMotion: (event.target as HTMLInputElement).checked });
  }

  /** Hands reduced-motion control back to the operating system. */
  protected followSystemMotion(): void {
    this.settings.setDisplay({ reduceMotion: null });
  }

  /** True when the OS asks for reduced motion, shown as the default beside the override. */
  protected systemReducesMotion(): boolean {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  }

  // ── Time & date ───────────────────────────────────────────────────────────

  /** Sets the clock style. @param hourCycle 'auto', 'h12' or 'h23'. */
  protected setHourCycle(hourCycle: HourCycle): void {
    this.settings.setDisplay({ hourCycle });
  }

  /** Sets the date ordering. @param dateFormat 'auto', 'dmy', 'mdy' or 'ymd'. */
  protected setDateFormat(dateFormat: DateFormat): void {
    this.settings.setDisplay({ dateFormat });
  }

  // ── About ─────────────────────────────────────────────────────────────────

  /** App version, shown in About. */
  protected readonly version = '1.4.0';

  /** The API host the app is talking to, so a support question can name it. */
  protected readonly serverHost = (() => {
    try { return new URL(this.config.apiBaseUrl).host; } catch { return this.config.apiBaseUrl; }
  })();

  /** Escape closes the dialog, matching every other dialog in the app. */
  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.close.emit();
  }
}
