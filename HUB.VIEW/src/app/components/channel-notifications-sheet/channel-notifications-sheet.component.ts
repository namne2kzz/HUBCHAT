import {
  ChangeDetectionStrategy, Component, HostListener, inject, input, OnInit, output, signal,
} from '@angular/core';
import { ChannelNotificationLevel } from '../../models/channel.model';
import { ChannelService } from '../../services/channel.service';
import { ToastService } from '../../core/services/toast.service';

/** One choice in the level list, with the one-line explanation that goes under it. */
interface LevelOption {
  value: ChannelNotificationLevel;
  label: string;
  hint: string;
}

/**
 * Per-channel notification override (screen spec page 18).
 *
 * A bottom sheet on a phone and a centred dialog on a pointer device. Separate from the global
 * settings because this is the one place a single noisy channel can be turned down without
 * changing how every other channel behaves.
 */
@Component({
  selector: 'app-channel-notifications-sheet',
  standalone: true,
  imports: [],
  templateUrl: './channel-notifications-sheet.component.html',
  styleUrl: './channel-notifications-sheet.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChannelNotificationsSheetComponent implements OnInit {
  private readonly channelSvc = inject(ChannelService);
  private readonly toast      = inject(ToastService);

  /** Channel being configured. */
  readonly channelId = input.required<string>();
  /** Channel name, for the heading. */
  readonly channelName = input<string>('');
  /** The member's current level. */
  readonly level = input<ChannelNotificationLevel>(ChannelNotificationLevel.Default);
  /** Whether the member has muted the channel. */
  readonly muted = input<boolean>(false);

  /** Emitted when the sheet should close. */
  readonly closed = output<void>();
  /** Emitted with the saved level + mute, so the parent can update its copy. */
  readonly saved = output<{ level: ChannelNotificationLevel; muted: boolean }>();

  readonly ChannelNotificationLevel = ChannelNotificationLevel;

  /** The level currently selected in the sheet. */
  protected readonly picked = signal<ChannelNotificationLevel>(ChannelNotificationLevel.Default);
  /** Whether mute is on in the sheet. */
  protected readonly pickedMuted = signal(false);
  /** True while the change is being saved. */
  protected readonly saving = signal(false);

  /** The choices offered, in decreasing noisiness. */
  protected readonly options: readonly LevelOption[] = [
    { value: ChannelNotificationLevel.Default, label: 'Use default', hint: 'Follow your notification settings.' },
    { value: ChannelNotificationLevel.AllMessages, label: 'All new messages', hint: 'Notify me about everything here.' },
    { value: ChannelNotificationLevel.MentionsAndDms, label: 'Mentions & DMs', hint: 'Only when someone needs me.' },
    { value: ChannelNotificationLevel.MentionsOnly, label: 'Mentions only', hint: 'Only when my name is used.' },
    { value: ChannelNotificationLevel.Nothing, label: 'Nothing', hint: 'Never notify me about this channel.' },
  ];

  ngOnInit(): void {
    this.picked.set(this.level());
    this.pickedMuted.set(this.muted());
  }

  /** Esc closes the sheet, like every other overlay in the app. */
  @HostListener('document:keydown.escape')
  protected onEscape(): void { this.closed.emit(); }

  /** Picks a level. @param value The level chosen. */
  protected pick(value: ChannelNotificationLevel): void { this.picked.set(value); }

  /** Toggles the mute switch. */
  protected toggleMute(): void { this.pickedMuted.update(v => !v); }

  /** Closes when the backdrop itself is clicked. @param e The click. */
  protected onBackdrop(e: MouseEvent): void {
    if ((e.target as HTMLElement).classList.contains('cns-backdrop')) this.closed.emit();
  }

  /** Saves the choice and closes. A failure leaves the sheet open so the change is not lost. */
  protected save(): void {
    if (this.saving()) return;
    this.saving.set(true);
    const level = this.picked();
    const muted = this.pickedMuted();

    this.channelSvc
      .setNotifications(this.channelId(), { level, muted, muteMinutes: null })
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.saved.emit({ level, muted });
          this.toast.show(`Notifications updated for #${this.channelName()}`);
          this.closed.emit();
        },
        error: () => {
          this.saving.set(false);
          this.toast.show('Could not save. Try again.');
        },
      });
  }
}
