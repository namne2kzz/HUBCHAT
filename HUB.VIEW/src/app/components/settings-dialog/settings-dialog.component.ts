import { ChangeDetectionStrategy, Component, HostListener, inject, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import { UserSettingsService } from '../../services/user-settings.service';
import { RealtimeService } from '../../services/realtime.service';
import { Theme, ThemeService } from '../../core/services/theme.service';

/**
 * All of the app's settings in one dialog, opened from "More settings" in the Settings tab.
 * The sidebar keeps only presence and sign-out: it is a 260px column and settings keep being
 * added, so the full list no longer fits there.
 */
@Component({
  selector: 'app-settings-dialog',
  standalone: true,
  imports: [DatePipe],
  templateUrl: './settings-dialog.component.html',
  styleUrl: './settings-dialog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SettingsDialogComponent {
  protected readonly settings = inject(UserSettingsService);
  protected readonly realtime = inject(RealtimeService);
  protected readonly theme    = inject(ThemeService);

  readonly close = output<void>();

  /** Toggles the quiet-hours schedule on/off. @param event Checkbox change event. */
  protected onQuietToggle(event: Event): void {
    this.settings.setQuietHours({ enabled: (event.target as HTMLInputElement).checked });
  }

  /** Updates a quiet-hours boundary time. @param field Which end. @param event Time input event. */
  protected onQuietTime(field: 'start' | 'end', event: Event): void {
    this.settings.setQuietHours({ [field]: (event.target as HTMLInputElement).value });
  }

  /** Toggles "only notify for @mentions while muted". @param event Checkbox event. */
  protected onOnlyMentionedToggle(event: Event): void {
    this.settings.setOnlyWhenMentioned((event.target as HTMLInputElement).checked);
  }

  /** Picks a theme directly (sun / moon), rather than toggling. @param theme Theme to apply. */
  protected setTheme(theme: Theme): void {
    this.theme.set(theme);
  }

  /** Escape closes the dialog, matching every other dialog in the app. */
  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.close.emit();
  }
}
