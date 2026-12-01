import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';

/**
 * A person's face: their uploaded picture when DASHBOARD has one, otherwise their initial on the
 * colour they chose there.
 *
 * One component for every avatar in the app, because the fallback rule is the part that is easy
 * to get subtly wrong — a broken image URL has to land on the initial rather than on a blank box,
 * and the colour class is meaningless without the letter on top of it.
 *
 * Size and shape stay with the caller: avatars here range from 20px in a mention to 168px on the
 * call stage, and every one of those already has a class that positions it.
 */
@Component({
  selector: 'app-user-avatar',
  standalone: true,
  imports: [],
  templateUrl: './user-avatar.component.html',
  styleUrl: './user-avatar.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserAvatarComponent {
  /** Display name; its first character is the fallback. */
  readonly name = input<string>('');
  /** Uploaded picture, or null/empty to use the colour and initial. */
  readonly avatarUrl = input<string | null>(null);
  /** Colour class from DASHBOARD, e.g. `bg-teal-600` or `avatar-accent`. */
  readonly avatarClass = input<string>('avatar-neutral');

  /** Set when the picture fails to load, so a dead URL falls back instead of showing nothing. */
  private readonly broken = signal(false);

  /** Whether to render the picture. */
  protected readonly showImage = computed(() => !!this.avatarUrl() && !this.broken());

  /** First character of the name, uppercased; empty for an empty name. */
  protected readonly initial = computed(() => this.name().trim().charAt(0).toUpperCase());

  /** Falls back to the initial when the picture cannot be loaded. */
  protected onError(): void {
    this.broken.set(true);
  }
}
