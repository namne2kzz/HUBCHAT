import { UserAvatarComponent } from '../user-avatar/user-avatar.component';
import {
  ChangeDetectionStrategy, Component, ElementRef, HostListener, inject, input, output, signal,
  viewChildren,
} from '@angular/core';
import { UserSettingsService } from '../../services/user-settings.service';
import { UserStatus } from '../../models/user-settings.model';
import { SettingsTab } from '../settings-dialog/settings-dialog.component';

/** One presence choice, carrying text as well as a dot (spec page 10, note 3). */
interface PresenceOption {
  value: UserStatus;
  label: string;
  short: string;
  dot: string;
}

/**
 * Account menu anchored to the rail avatar (screen spec page 10).
 *
 * Holds only what is about *you right now*: who is signed in, your status, your presence, and the
 * way out. Everything configurable lives in the settings dialog, so there is one place to look for
 * a setting rather than two.
 */
@Component({
  selector: 'app-avatar-menu',
  standalone: true,
  imports: [UserAvatarComponent],
  templateUrl: './avatar-menu.component.html',
  styleUrl: './avatar-menu.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AvatarMenuComponent {
  protected readonly settings = inject(UserSettingsService);

  /** Display name shown at the top of the menu. */
  readonly userName = input<string>('');
  /** Email shown under the name. */
  readonly userEmail = input<string>('');
  /** Uploaded picture, or null to fall back to the colour class. */
  readonly avatarUrl = input<string | null>(null);
  /** Avatar colour class chosen in DASHBOARD. */
  readonly avatarClass = input<string>('avatar-accent');
  /** Viewport y of the anchor (the rail avatar), so the menu sits beside it. */
  readonly anchorBottom = input<number>(0);
  /** The user's custom status text, when they have one set. */
  readonly customStatusText = input<string | null>(null);
  /** The custom status emoji, when set. */
  readonly customStatusEmoji = input<string>('');

  /** Close the menu. */
  readonly closed = output<void>();
  /** Open Settings on its Status pane. */
  readonly setStatusRequested = output<void>();
  /** Open Settings on a named pane; the mobile "You" tab lists one row per group. */
  readonly settingsRequested = output<SettingsTab>();
  /** Sign out (the parent confirms first). */
  readonly signOut = output<void>();

  /** Every focusable row, in visual order, for arrow-key navigation (spec note 1). */
  private readonly rows = viewChildren<ElementRef<HTMLButtonElement>>('row');

  /** Index of the row currently focused, or -1 before the first arrow press. */
  private readonly focused = signal(-1);

  /** Presence choices, each with a dot AND a word — colour alone is not a label. */
  protected readonly presenceOptions: readonly PresenceOption[] = [
    { value: 'Active',       label: 'Active',         short: 'Active', dot: 'presence-online' },
    { value: 'Away',         label: 'Away',           short: 'Away',   dot: 'presence-away' },
    { value: 'DoNotDisturb', label: 'Do Not Disturb', short: 'DND',    dot: 'presence-dnd' },
  ];

  /** Sets presence. @param status The chosen status. */
  protected pickPresence(status: UserStatus): void {
    this.settings.setStatus(status);
  }

  /** Opens the status dialog and closes the menu. */
  protected goToStatus(): void {
    this.setStatusRequested.emit();
    this.closed.emit();
  }

  /**
   * Settings groups reachable from the mobile "You" tab (spec page 10, note 5). Hidden on
   * desktop, where the menu is a popover beside a rail and Settings has its own entry.
   */
  protected readonly settingsGroups: readonly { tab: SettingsTab; label: string }[] = [
    { tab: 'notifications', label: 'Notifications' },
    { tab: 'appearance',    label: 'Appearance' },
    { tab: 'time',          label: 'Time & date' },
    { tab: 'about',         label: 'About' },
  ];

  /** Opens Settings on one group and closes the menu. @param tab The pane to show. */
  protected goToSettings(tab: SettingsTab): void {
    this.settingsRequested.emit(tab);
    this.closed.emit();
  }

  /** Esc closes, like every other overlay in the app. */
  @HostListener('document:keydown.escape')
  protected onEscape(): void { this.closed.emit(); }

  /**
   * Moves focus between rows with the arrow keys, wrapping at both ends.
   * @param e The keydown; only the arrow keys are handled, so typing is unaffected.
   */
  @HostListener('keydown', ['$event'])
  protected onKeydown(e: KeyboardEvent): void {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();

    const items = this.rows();
    if (!items.length) return;
    // Start from whichever row has focus, so arrowing after a click continues from there.
    const current = items.findIndex(r => r.nativeElement === document.activeElement);
    const from = current === -1 ? (step === 1 ? -1 : 0) : current;
    const next = (from + step + items.length) % items.length;
    this.focused.set(next);
    items[next].nativeElement.focus();
  }

  /** Closes when the backdrop itself is clicked (spec note 1). @param e The click. */
  protected onBackdrop(e: MouseEvent): void {
    if ((e.target as HTMLElement).classList.contains('am-backdrop')) this.closed.emit();
  }
}
