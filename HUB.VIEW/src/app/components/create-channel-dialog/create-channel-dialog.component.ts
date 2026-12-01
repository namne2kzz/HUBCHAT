import {
  ChangeDetectionStrategy, Component, computed, DestroyRef, HostListener, inject, input, output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { ChannelService } from '../../services/channel.service';
import { DirectoryService } from '../../services/directory.service';
import { ChannelDto, ChannelType } from '../../models/channel.model';
import { DirectoryUser } from '../../models/directory.model';
import { isValidChannelName, normalizeChannelName } from '../../utils/channel-name.util';
import { UserAvatarComponent } from '../user-avatar/user-avatar.component';

/** Longest channel name the server accepts (CreateChannelValidator). */
const MAX_NAME_LEN = 100;

/** Show the counter only inside this many characters of the limit. */
const NAME_WARN_AT = 20;

/**
 * Two-step dialog for creating a channel (screen spec page 5).
 *
 * Step 1 names and describes the channel; step 2 picks who to add. Step 2 is skippable — the
 * channel is created either way, so a slow people list never blocks the thing being made.
 */
@Component({
  selector: 'app-create-channel-dialog',
  standalone: true,
  imports: [FormsModule, UserAvatarComponent],
  templateUrl: './create-channel-dialog.component.html',
  styleUrl: './create-channel-dialog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CreateChannelDialogComponent {
  private readonly channelSvc = inject(ChannelService);
  private readonly directory  = inject(DirectoryService);
  private readonly destroyRef = inject(DestroyRef);

  /** The workspace (DASHBOARD repository) to create the channel in. */
  readonly workspaceId = input.required<string>();

  /** Name of that workspace, shown in the Hub field so the target is never in doubt. */
  readonly hubName = input<string>('');

  /** Emits the created channel DTO. */
  readonly created = output<ChannelDto>();

  /** Emits void when the dialog should be closed without creating. */
  readonly closed = output<void>();

  readonly ChannelType = ChannelType;
  readonly MAX_NAME_LEN = MAX_NAME_LEN;

  // ── Step 1 state ──────────────────────────────────────────────────────────
  /** Which step is showing; 1 is the channel's details, 2 is who to add. */
  protected readonly step    = signal<1 | 2>(1);
  protected readonly name    = signal('');
  protected readonly topic   = signal('');
  protected readonly type    = signal<ChannelType>(ChannelType.Public);
  protected readonly loading = signal(false);
  protected readonly error   = signal<string | null>(null);

  // ── Step 2 state ──────────────────────────────────────────────────────────
  /** Everyone in the workspace, loaded once when step 2 is first reached. */
  private readonly people  = signal<DirectoryUser[]>([]);
  protected readonly loadingPeople = signal(false);
  protected readonly query    = signal('');
  /** Users picked to be added, in the order they were picked. */
  protected readonly selected = signal<DirectoryUser[]>([]);

  /** Characters still available in the name field. */
  protected readonly remaining = computed(() => MAX_NAME_LEN - this.name().length);

  /**
   * Whether the remaining-character count is worth showing. A bare "100" beside an empty field
   * explains nothing — the limit only becomes information once it is nearly reached.
   */
  protected readonly showRemaining = computed(() => this.remaining() <= NAME_WARN_AT);

  /**
   * Whether a channel of this name already exists in this hub.
   *
   * Best-effort: the cache holds the channels this user can see, so a private channel they are
   * not in will not be caught here. The server is still the authority — this only saves a round
   * trip for the common case.
   */
  protected readonly duplicate = computed(() => {
    const n = this.name();
    if (!n) return false;
    const ws = this.workspaceId();
    return (this.channelSvc.channelsCache() ?? [])
      .some(c => c.workspaceId === ws && c.name.toLowerCase() === n.toLowerCase());
  });

  /** True when the name can be submitted. */
  protected readonly nameValid = computed(() =>
    isValidChannelName(this.name()) && !this.duplicate());

  /** Workspace members matching the search, minus the ones already picked. */
  protected readonly candidates = computed(() => {
    const q    = this.query().toLowerCase().trim();
    const left = this.people().filter(p => !p.isDeleted);
    return q
      ? left.filter(p => p.name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q))
      : left;
  });

  /** Switches between Public and Private. @param t Type to set. */
  protected setType(t: ChannelType): void { this.type.set(t); }

  /**
   * Normalises the name as it is typed, so the field always shows the name that will be created
   * rather than rewriting it silently on submit (spec page 5, note 1).
   * @param raw What the user typed.
   */
  protected onNameInput(raw: string): void {
    // Keep a trailing hyphen while typing: the user pressing space after "thiet" means they are
    // about to start a new word, and trimming it there merges the words ("thietke").
    this.name.set(normalizeChannelName(raw, false));
    if (this.error()) this.error.set(null);
  }

  /** Trims the trailing hyphen once the user leaves the field — the name is finished by then. */
  protected onNameBlur(): void {
    this.name.set(normalizeChannelName(this.name()));
  }

  /** Updates the people search. @param event Native input event. */
  protected onQueryInput(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
  }

  // ── Step navigation ───────────────────────────────────────────────────────

  /** Moves to the member step, loading the workspace's people on first arrival. */
  protected next(): void {
    const n = normalizeChannelName(this.name());
    this.name.set(n);
    if (!this.validateName(n)) return;

    this.step.set(2);
    if (this.people().length || this.loadingPeople()) return;

    this.loadingPeople.set(true);
    this.directory.listWorkspaceMembers(this.workspaceId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: people => { this.people.set(people); this.loadingPeople.set(false); },
        // A failed people list must not block creating the channel; step 2 is optional anyway.
        error: () => { this.loadingPeople.set(false); this.error.set('Could not load people.'); },
      });
  }

  /** Returns to step 1 with everything typed still in place. */
  protected back(): void {
    this.step.set(1);
    this.error.set(null);
  }

  /** Adds someone to the pick list. @param user The person to add. */
  protected pick(user: DirectoryUser): void {
    if (this.isSelected(user.id)) return;
    this.selected.update(s => [...s, user]);
    this.query.set('');
  }

  /** Removes someone from the pick list. @param id The user id to drop. */
  protected unpick(id: string): void {
    this.selected.update(s => s.filter(u => u.id !== id));
  }

  /** Whether a user is already picked. @param id User id. @returns True when picked. */
  protected isSelected(id: string): boolean {
    return this.selected().some(u => u.id === id);
  }

  // ── Submit ────────────────────────────────────────────────────────────────

  /**
   * Creates the channel, then adds whoever was picked.
   *
   * Member adds happen after creation because the create command takes no member list. They are
   * not allowed to fail the whole operation: the channel exists by then, so a failed add reports
   * who was missed rather than discarding a channel the user asked for.
   */
  protected submit(): void {
    if (this.loading()) return;

    const n = normalizeChannelName(this.name());
    this.name.set(n);
    if (!this.validateName(n)) { this.step.set(1); return; }

    this.loading.set(true);
    this.error.set(null);

    this.channelSvc.create({
      workspaceId: this.workspaceId(),
      name: n,
      type: this.type(),
      topic: this.topic().trim() || undefined,
    }).subscribe({
      next: ch => this.addPicked(ch),
      error: () => {
        this.loading.set(false);
        this.error.set('Could not create channel. Try again.');
      },
    });
  }

  /**
   * Adds the picked members to a freshly created channel and finishes.
   * @param channel The channel that was just created.
   */
  private addPicked(channel: ChannelDto): void {
    const picked = this.selected();
    if (!picked.length) { this.finish(channel); return; }

    forkJoin(picked.map(u =>
      this.channelSvc.addMember(channel.id, { userId: u.id }).pipe(
        map(() => null),
        // Collect the failures instead of aborting: the others should still get in.
        catchError(() => of(u.name)),
      )))
      .subscribe(results => {
        const failed = results.filter((r): r is string => r !== null);
        this.finish({ ...channel, memberCount: channel.memberCount + picked.length - failed.length },
                    failed);
      });
  }

  /**
   * Emits the created channel and closes.
   * @param channel The channel to hand back to the shell.
   * @param failed Names of people who could not be added, if any.
   */
  private finish(channel: ChannelDto, failed: readonly string[] = []): void {
    this.loading.set(false);
    // The channel exists either way, so this is reported on the way out rather than as a blocker.
    if (failed.length) {
      this.error.set(`Channel created, but could not add: ${failed.join(', ')}.`);
      return;
    }
    this.created.emit(channel);
  }

  /**
   * Checks a name and sets the error message when it fails.
   * @param n An already normalised name.
   * @returns True when the name can be used.
   */
  private validateName(n: string): boolean {
    if (!n) { this.error.set('Channel name is required.'); return false; }
    if (!isValidChannelName(n)) { this.error.set('Use between 2 and 100 characters.'); return false; }
    if (this.duplicate()) { this.error.set('A channel with this name already exists.'); return false; }
    return true;
  }

  /** Closes the dialog when backdrop is clicked. @param event Mouse event. */
  protected onBackdrop(event: MouseEvent): void {
    if ((event.target as HTMLElement).classList.contains('dialog-backdrop'))
      this.closed.emit();
  }

  /** Escape closes the dialog, matching ConfirmDialogComponent. */
  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.closed.emit();
  }
}
