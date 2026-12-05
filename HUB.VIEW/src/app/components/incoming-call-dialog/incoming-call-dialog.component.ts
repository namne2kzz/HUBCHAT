import {
  ChangeDetectionStrategy, Component, computed, input, output,
} from '@angular/core';
import { UserAvatarComponent } from '../user-avatar/user-avatar.component';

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
  imports: [UserAvatarComponent],
  templateUrl: './incoming-call-dialog.component.html',
  styleUrl: './incoming-call-dialog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IncomingCallDialogComponent {
  /** Name of the conversation the call is in. */
  readonly title = input.required<string>();
  /** Avatar colour class, matching the rest of the app. */
  readonly avatarClass = input('bg-slate-600');
  /** Uploaded picture of the caller, or null to fall back to the colour. */
  readonly avatarUrl = input<string | null>(null);

  /**
   * What is happening, under the name. Defaults to a plain ringing call; an invite overrides
   * it to say who is asking and to what, which a bare "Incoming call" would not.
   */
  readonly subtitle = input('Incoming call');

  /** The user accepted; the shell opens the pre-join screen. */
  readonly accepted = output<void>();
  /** The user declined; the caller is told. */
  readonly declined = output<void>();

  /** First letter for the avatar. */
  protected readonly initial = computed(() => this.title().charAt(0).toUpperCase());
}
