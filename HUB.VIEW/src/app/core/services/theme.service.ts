import { Injectable, signal } from '@angular/core';
import { StorageService } from './storage.service';
import { StorageKeys } from '../constants/storage-keys.constant';

export type Theme = 'light' | 'dark';

/** What the user picked. 'system' tracks the OS and re-resolves when the OS flips. */
export type ThemeChoice = Theme | 'system';

/**
 * The accent hue, chosen independently of light/dark. Each is a palette in
 * `styles/theme.css` under `html[data-accent]`; the surfaces still come from the theme.
 */
export type Accent = 'epoch' | 'orange' | 'blue' | 'violet' | 'green' | 'rose' | 'teal' | 'slate';

/** Accent options, in the order the Appearance pane lists them. */
export const ACCENTS: readonly { value: Accent; label: string; swatch: string }[] = [
  // The swatch is the light-mode solid, so the chip looks the same in either theme.
  { value: 'epoch',  label: 'Epoch',  swatch: '#0E9F8E' },
  { value: 'orange', label: 'Orange', swatch: '#FF6A1A' },
  { value: 'blue',   label: 'Blue',   swatch: '#3B82F6' },
  { value: 'violet', label: 'Violet', swatch: '#9168F7' },
  { value: 'green',  label: 'Green',  swatch: '#16A34A' },
  { value: 'rose',   label: 'Rose',   swatch: '#F43F5E' },
  // Carried over from DASHBOARD so the two apps offer the same hues.
  { value: 'teal',   label: 'Teal',   swatch: '#0D9488' },
  { value: 'slate',  label: 'Slate',  swatch: '#64748B' },
];

/** The Epoch Team brand hue. It has its own `[data-accent="epoch"]` palette, so unlike
 *  the previous default it is applied by attribute like every other accent. */
const DEFAULT_ACCENT: Accent = 'epoch';

/**
 * Manages the app theme.
 *
 * The theme is applied as `data-theme="light|dark"` on <html>; every colour in the
 * app resolves from the CSS custom properties declared in `src/styles/theme.css`,
 * so switching themes never requires touching component styles.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly storage = new StorageService();

  /** The theme actually in effect. Read it in templates/components instead of touching the DOM. */
  readonly theme = signal<Theme>('light');

  /** What the user chose — 'system' included, so the Appearance cards can show it selected. */
  readonly choice = signal<ThemeChoice>(this.loadChoice());

  /** The selected accent hue. Persisted separately from light/dark, so the two combine freely. */
  readonly accent = signal<Accent>(this.loadAccent());

  /** The options the Appearance pane renders. */
  readonly accents = ACCENTS;

  private readonly darkQuery = window.matchMedia?.('(prefers-color-scheme: dark)');

  constructor() {
    this.theme.set(this.resolve(this.choice()));
    this.applyTheme(this.theme());
    this.applyAccent(this.accent());

    // Follow the OS while the choice is 'system' — a laptop that flips at sunset should flip here too.
    this.darkQuery?.addEventListener('change', () => {
      if (this.choice() === 'system') {
        this.theme.set(this.resolve('system'));
        this.applyTheme(this.theme());
      }
    });
  }

  /**
   * Applies a theme choice and persists it.
   * @param choice 'light', 'dark', or 'system' to follow the OS.
   */
  set(choice: ThemeChoice): void {
    this.choice.set(choice);
    this.storage.set(StorageKeys.theme, choice);
    this.theme.set(this.resolve(choice));
    this.applyTheme(this.theme());
  }

  /**
   * Applies an accent hue and persists it.
   * @param accent The hue to use.
   */
  setAccent(accent: Accent): void {
    this.accent.set(accent);
    this.storage.set(StorageKeys.accent, accent);
    this.applyAccent(accent);
  }

  /** Toggles between light and dark theme. */
  toggle(): void {
    this.set(this.theme() === 'dark' ? 'light' : 'dark');
  }

  /** Resolves a choice to the theme to actually render. @param choice The user's choice. */
  private resolve(choice: ThemeChoice): Theme {
    if (choice === 'light' || choice === 'dark') return choice;
    return this.darkQuery?.matches ? 'dark' : 'light';
  }

  /** The stored choice; defaults to following the OS. */
  private loadChoice(): ThemeChoice {
    const stored = this.storage.get<ThemeChoice>(StorageKeys.theme);
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored;
    return 'system';
  }

  /** The stored accent; anything unrecognised falls back to the brand hue. */
  private loadAccent(): Accent {
    const stored = this.storage.get<Accent>(StorageKeys.accent);
    return ACCENTS.some(a => a.value === stored) ? stored! : DEFAULT_ACCENT;
  }

  /**
   * Puts the accent on <html>. Every accent now carries an attribute, including the
   * default: the bare `:root` palette in theme.css is orange's, which is no longer
   * the default, so removing the attribute would silently show the wrong hue.
   */
  private applyAccent(accent: Accent): void {
    document.documentElement.setAttribute('data-accent', accent);
  }

  private applyTheme(theme: Theme): void {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    // Kept in sync for Tailwind's `dark:` variant and any legacy class selectors.
    root.classList.toggle('dark', theme === 'dark');
    root.classList.toggle('light', theme === 'light');
  }
}
