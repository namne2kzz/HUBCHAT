import {
  ChangeDetectionStrategy, Component, DestroyRef, HostListener,
  OnInit, computed, effect, inject, input, output, signal,
} from '@angular/core';
import { MediaDevicesService } from '../../core/services/media-devices.service';
import { CallPreviewChoice, MediaError } from '../../models/call.model';
import { StorageService } from '../../core/services/storage.service';
import { AppDropdownComponent } from '../app-dropdown/app-dropdown.component';
import { DropdownOption } from '../../models/dropdown.model';

/** Remembers the last devices chosen, so the picker is not a fresh decision every call. */
const PREF_KEY = 'hub_call_devices';
const PREVIEW_SIZE_KEY = 'hub_call_preview_size';

/** Smallest usable dialog: below this the stage and the device column stop fitting side by side. */
const MIN_W = 560;
const MIN_H = 420;

/** Shape persisted under {@link PREF_KEY}. */
interface DevicePrefs {
  microphoneId?: string;
  speakerId?: string;
  cameraId?: string;
  micMuted?: boolean;
}

/**
 * Pre-join screen, the one place where devices are chosen before anyone is disturbed.
 *
 * Modelled on Teams: the preview stage is the large element even though audio has nothing to
 * show in it yet, because that is where video will land, and a dialog that changes shape when
 * video ships would be a second design.
 */
@Component({
  selector: 'app-call-preview-dialog',
  standalone: true,
  imports: [AppDropdownComponent],
  templateUrl: './call-preview-dialog.component.html',
  styleUrl: './call-preview-dialog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CallPreviewDialogComponent implements OnInit {
  private readonly media   = inject(MediaDevicesService);
  private readonly storage = inject(StorageService);
  private readonly destroyRef = inject(DestroyRef);

  /** Who or what is being called — shown in the header. */
  readonly title = input.required<string>();
  /** Avatar initial for the stage placeholder. */
  readonly avatarText = input('');
  /** Avatar colour class, matching the rest of the app. */
  readonly avatarClass = input('bg-slate-600');
  /** True while the join request is in flight. */
  readonly joining = input(false);
  /** Wording of the confirm button: ringing someone differs from walking into a room. */
  readonly joinLabel = input('Call');

  readonly closed = output<void>();
  /** Emits the chosen devices when the user confirms. */
  readonly join = output<CallPreviewChoice>();

  protected readonly microphones = this.media.microphones;
  protected readonly speakers    = this.media.speakers;
  protected readonly level       = this.media.level;

  protected readonly cameras  = this.media.cameras;

  protected readonly micId     = signal('');
  protected readonly spkId     = signal('');
  protected readonly camId     = signal('');
  protected readonly micMuted  = signal(false);
  /** Joining with the camera off is the default: a call should never surprise you on camera. */
  protected readonly cameraOff = signal(true);

  /** Live preview stream, or null when the camera is off or refused. */
  protected readonly previewStream = signal<MediaStream | null>(null);

  /**
   * Dialog size in pixels, or null to use the CSS default. Remembered, because someone who
   * resizes once wants that size every call.
   */
  protected readonly size = signal<{ w: number; h: number } | null>(
    this.storage.get<{ w: number; h: number }>(PREVIEW_SIZE_KEY) ?? null);

  /** True while a corner drag is in progress. */
  private resizing = false;

  /**
   * Starts a corner resize. Pointer events rather than mouse, so a pen or touch works too, and
   * capture so the drag survives the pointer leaving the small grip.
   * @param e The pointerdown on the grip.
   */
  protected startResize(e: PointerEvent): void {
    e.preventDefault();
    const dialog = (e.currentTarget as HTMLElement).closest('.cp-dialog') as HTMLElement | null;
    if (!dialog) return;

    const rect = dialog.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY, w: rect.width, h: rect.height };
    const grip = e.currentTarget as HTMLElement;
    grip.setPointerCapture(e.pointerId);
    this.resizing = true;

    const move = (ev: PointerEvent): void => {
      // Clamped to the viewport as well as to the minimum: a dialog dragged larger than the
      // window cannot be dragged back, because its own grip ends up off screen. The minimum is
      // applied last, so a short window cannot squeeze the dialog below a usable size — there
      // the dialog overflows and the body scrolls, which is the lesser problem.
      const w = Math.max(MIN_W, Math.min(start.w + (ev.clientX - start.x), window.innerWidth - 24));
      const h = Math.max(MIN_H, Math.min(start.h + (ev.clientY - start.y), window.innerHeight - 24));
      this.size.set({ w: Math.round(w), h: Math.round(h) });
    };

    const up = (): void => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
      this.resizing = false;
      const s = this.size();
      if (s) this.storage.set(PREVIEW_SIZE_KEY, s);
    };

    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
  }
  /** Why the microphone could not be opened, or null while it is fine. */
  protected readonly micError = signal<MediaError | null>(null);
  /** Why the camera could not be opened, or null while it is fine. */
  protected readonly camError = signal<MediaError | null>(null);
  protected readonly checking = signal(true);

  /** Speaker choice only means something where the browser implements setSinkId. */
  protected readonly canPickSpeaker = computed(() => this.speakers().length > 0);

  /** The meter reads zero while muted, so it does not look broken. */
  protected readonly meterValue = computed(() => (this.micMuted() ? 0 : this.level()));

  /** Twelve segments light up in order — a bar chart reads as "level", a single bar as "on". */
  protected readonly segments = computed(() => {
    const lit = Math.round(this.meterValue() * 12);
    return Array.from({ length: 12 }, (_, i) => i < lit);
  });

  protected readonly errorText = computed(() => {
    switch (this.micError()) {
      case 'denied':  return 'Microphone blocked. Allow it in your browser’s site settings, then reopen this dialog.';
      case 'missing': return 'No microphone found. Plug one in and reopen this dialog.';
      case 'busy':    return 'Your microphone is in use by another app. Close it and try again.';
      case 'unknown': return 'Could not open the microphone on this browser.';
      default:        return '';
    }
  });

  protected readonly camErrorText = computed(() => {
    switch (this.camError()) {
      case 'denied':  return 'Camera blocked. Allow it in your browser’s site settings, then try again.';
      case 'missing': return 'No camera found.';
      case 'busy':    return 'Your camera is in use by another app.';
      case 'unknown': return 'Could not open the camera on this browser.';
      default:        return '';
    }
  });

  /** Joining without a microphone is allowed — listening is a legitimate way to attend. */
  protected readonly canJoin = computed(() => !this.joining());

  constructor() {
    // Re-open capture whenever the chosen microphone changes, including the first run.
    effect(() => {
      const id = this.micId();
      void this.openMic(id);
    });

    // Same for the camera, which also has to close again when it is switched off.
    effect(() => {
      const off = this.cameraOff();
      const id  = this.camId();
      void this.openCamera(off, id);
    });

    this.destroyRef.onDestroy(() => {
      this.media.stopMicrophone();
      this.media.stopCamera();
    });
  }

  /** Restores the last-used devices before the first capture, so it opens the right one. */
  ngOnInit(): void {
    const prefs = this.storage.get<DevicePrefs>(PREF_KEY) ?? {};
    this.spkId.set(prefs.speakerId ?? '');
    this.micMuted.set(prefs.micMuted ?? false);
    this.camId.set(prefs.cameraId ?? '');
    // Deliberately not restored from prefs: the camera starts off every time, so a call never
    // opens with a live picture the person did not ask for in this moment.
    this.cameraOff.set(true);
    // Set last: this triggers the effect that opens capture.
    this.micId.set(prefs.microphoneId ?? '');
  }

  /** Closes on Escape, matching every other dialog in the app. */
  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.closed.emit();
  }

  /** Closes when the backdrop itself is clicked, ignoring clicks inside the panel. */
  protected onBackdrop(e: MouseEvent): void {
    // A resize that ended past the dialog edge lands its click on the backdrop; closing there
    // would throw away the call the person was about to make.
    if (this.resizing) return;
    if (e.target === e.currentTarget) this.closed.emit();
  }

  /** @param e Change event from the microphone picker. */
  /**
   * Choices for a device picker. The stored value is the device's index, because the shared
   * dropdown keys on numbers while a `deviceId` is a string; -1 is "system default".
   * @param devices Devices to offer.
   * @param empty Label shown when there are none.
   * @returns Options for the dropdown.
   */
  private toOptions(devices: readonly { id: string; label: string }[], empty: string): DropdownOption[] {
    if (!devices.length) return [{ value: -1, label: empty }];
    return [{ value: -1, label: 'Default' },
            ...devices.map((d, i) => ({ value: i, label: d.label }))];
  }

  protected readonly micOptions = computed(() =>
    this.toOptions(this.microphones(), this.checking() ? 'Checking…' : 'No microphone'));
  protected readonly spkOptions = computed(() => this.toOptions(this.speakers(), 'No speaker'));
  protected readonly camOptions = computed(() => this.toOptions(this.cameras(), 'No camera'));

  /** Index of the chosen microphone, or -1 for the default. */
  protected readonly micIndex = computed(() => {
    const i = this.microphones().findIndex(d => d.id === this.micId());
    return i < 0 ? -1 : i;
  });

  /** Index of the chosen speaker, or -1 for the default. */
  protected readonly spkIndex = computed(() => {
    const i = this.speakers().findIndex(d => d.id === this.spkId());
    return i < 0 ? -1 : i;
  });

  /** @param i Index chosen in the microphone picker, or -1 for the default. */
  protected onMicPicked(i: number | null): void {
    this.micId.set(i === null || i < 0 ? '' : this.microphones()[i]?.id ?? '');
  }

  /** @param i Index chosen in the speaker picker, or -1 for the default. */
  protected onSpeakerPicked(i: number | null): void {
    this.spkId.set(i === null || i < 0 ? '' : this.speakers()[i]?.id ?? '');
  }

  /** Index of the chosen camera, or -1 for the default. */
  protected readonly camIndex = computed(() => {
    const i = this.cameras().findIndex(d => d.id === this.camId());
    return i < 0 ? -1 : i;
  });

  /** @param i Index chosen in the camera picker, or -1 for the default. */
  protected onCameraPicked(i: number | null): void {
    this.camId.set(i === null || i < 0 ? '' : this.cameras()[i]?.id ?? '');
  }

  protected toggleMute(): void {
    this.micMuted.update(m => !m);
  }

  protected toggleCamera(): void {
    this.cameraOff.update(off => !off);
  }

  /** Confirms the choice, remembering it for next time. */
  protected confirm(): void {
    const choice: CallPreviewChoice = {
      microphoneId: this.micId(),
      speakerId: this.spkId(),
      cameraId: this.camId(),
      micMuted: this.micMuted(),
      cameraOff: this.cameraOff(),
    };
    this.storage.set<DevicePrefs>(PREF_KEY, {
      microphoneId: choice.microphoneId,
      speakerId: choice.speakerId,
      cameraId: choice.cameraId,
      micMuted: choice.micMuted,
    });
    this.join.emit(choice);
  }

  private async openMic(deviceId: string): Promise<void> {
    this.checking.set(true);
    const err = await this.media.openMicrophone(deviceId);
    this.micError.set(err);
    this.checking.set(false);
  }

  /**
   * Opens or closes the preview camera.
   * @param off True to close it.
   * @param deviceId Camera to open, or empty for the default.
   */
  private async openCamera(off: boolean, deviceId: string): Promise<void> {
    if (off) {
      this.media.stopCamera();
      this.previewStream.set(null);
      // The error is left alone: turning the camera off is also how a refusal is recorded,
      // and clearing it here would wipe the message before it is ever shown.
      return;
    }

    this.camError.set(null);

    const result = await this.media.openCamera(deviceId);
    if (typeof result === 'string') {
      this.previewStream.set(null);
      // Back to off, so the button matches what the person can actually see. This re-runs the
      // effect, which is why the off branch above must not clear the error set here.
      this.cameraOff.set(true);
      this.camError.set(result);
      return;
    }

    this.camError.set(null);
    this.previewStream.set(result);
  }
}
