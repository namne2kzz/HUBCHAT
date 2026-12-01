import {
  ChangeDetectionStrategy, Component, computed, input, output,
} from '@angular/core';

/**
 * The prompt for a call someone else started.
 *
 * Mounted by the shell rather than by a channel page, because a ringing call has to reach the
 * person wherever they are — a prompt that only exists while the right conversation is open is
 * a prompt nobody sees. It is deliberately a blocking dialog: a highlighted button in a corner
 * was the first attempt, and it went unnoticed.
 */
@Component({
  selector: 'app-incoming-call-dialog',
  standalone: true,
  imports: [],
  templateUrl: './incoming-call-dialog.component.html',
  styleUrl: './incoming-call-dialog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IncomingCallDialogComponent {
  /** Name of the conversation the call is in. */
  readonly title = input.required<string>();
  /** Avatar colour class, matching the rest of the app. */
  readonly avatarClass = input('bg-slate-600');

  /** The user accepted; the shell opens the pre-join screen. */
  readonly accepted = output<void>();
  /** The user declined; the caller is told. */
  readonly declined = output<void>();

  /** First letter for the avatar. */
  protected readonly initial = computed(() => this.title().charAt(0).toUpperCase());
}
