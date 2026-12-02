import { Injectable, signal } from '@angular/core';
import { MediaDeviceOption, MediaError } from '../../models/call.model';

/** Smoothing applied to the level meter. Raw RMS jitters too fast to read. */
const LEVEL_SMOOTHING = 0.75;

/** FFT size for the analyser. 512 is enough for a level meter and cheap to run. */
const FFT_SIZE = 512;

/**
 * Opens microphones and reports what the browser can see.
 *
 * Split out of the pre-join dialog because an in-call device switcher needs exactly the same
 * enumeration and the same error wording, and because a component cannot be trusted to release
 * a capture stream on every path out — a held microphone shows an indicator in the user's
 * browser chrome long after the dialog is gone.
 */
@Injectable({ providedIn: 'root' })
export class MediaDevicesService {
  /** Microphones, once permission has been granted. Empty before that. */
  readonly microphones = signal<MediaDeviceOption[]>([]);
  /** Speakers. Empty on browsers that do not expose output devices (Firefox, Safari). */
  readonly speakers = signal<MediaDeviceOption[]>([]);
  /** Cameras. Enumerated now so the video step does not need its own pass. */
  readonly cameras = signal<MediaDeviceOption[]>([]);

  /** Smoothed microphone level, 0–1. Only moves while a preview stream is open. */
  readonly level = signal(0);

  private stream?: MediaStream;
  /** Preview camera stream, separate from the microphone's so each can be stopped alone. */
  private cameraStream?: MediaStream;
  private audioCtx?: AudioContext;
  private analyser?: AnalyserNode;
  private rafId?: number;

  /** True when the browser can capture at all. False in insecure contexts and old browsers. */
  get supported(): boolean {
    return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  }

  constructor() {
    // Plugging in a headset mid-call changes the list; without this the picker keeps offering
    // devices that are gone and hides the one just connected.
    navigator.mediaDevices?.addEventListener?.('devicechange', () => void this.refreshDevices());
  }

  /**
   * Opens a microphone and starts the level meter.
   * @param deviceId Microphone to open, or empty for the system default.
   * @returns Null on success, or why it failed.
   */
  async openMicrophone(deviceId = ''): Promise<MediaError | null> {
    if (!this.supported) return 'unknown';

    this.stopMicrophone();
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: deviceId ? { deviceId: { exact: deviceId } } : true,
        video: false,
      });
    } catch (err) {
      return this.classify(err);
    }

    // Labels stay blank until a capture has been granted, so this runs after, not before.
    await this.refreshDevices();
    this.startMeter(this.stream);
    return null;
  }

  /**
   * Opens a camera for the pre-join preview.
   *
   * Kept on its own stream rather than added to the microphone's: the two are toggled
   * independently, and stopping one must not take the other's tracks with it.
   * @param deviceId Camera to open, or empty for the system default.
   * @returns The live stream on success, or why it failed.
   */
  async openCamera(deviceId = ''): Promise<MediaStream | MediaError> {
    if (!this.supported) return 'unknown';

    this.stopCamera();
    try {
      this.cameraStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: deviceId ? { deviceId: { exact: deviceId } } : true,
      });
    } catch (err) {
      return this.classify(err);
    }

    // Labels stay blank until a capture has been granted, so this runs after, not before.
    await this.refreshDevices();
    return this.cameraStream;
  }

  /** Releases the camera. Safe to call when nothing is open. */
  stopCamera(): void {
    this.cameraStream?.getTracks().forEach(t => t.stop());
    this.cameraStream = undefined;
  }

  /** Releases the microphone and stops the meter. Safe to call when nothing is open. */
  stopMicrophone(): void {
    if (this.rafId !== undefined) { cancelAnimationFrame(this.rafId); this.rafId = undefined; }
    this.analyser = undefined;
    void this.audioCtx?.close().catch(() => { /* already closed */ });
    this.audioCtx = undefined;
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = undefined;
    this.level.set(0);
  }

  /**
   * Re-reads the device lists. Call after a permission grant or a device change.
   * @returns Resolves once the signals are updated.
   */
  async refreshDevices(): Promise<void> {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const all = await navigator.mediaDevices.enumerateDevices().catch(() => [] as MediaDeviceInfo[]);

    const pick = (kind: MediaDeviceKind, fallback: string): MediaDeviceOption[] =>
      all.filter(d => d.kind === kind)
         .map((d, i) => ({ id: d.deviceId, label: d.label || `${fallback} ${i + 1}` }));

    this.microphones.set(pick('audioinput', 'Microphone'));
    this.speakers.set(pick('audiooutput', 'Speaker'));
    this.cameras.set(pick('videoinput', 'Camera'));
  }

  /** Starts an animation-frame loop that publishes a smoothed RMS level. */
  private startMeter(stream: MediaStream): void {
    // Safari still only has the prefixed constructor.
    const Ctor: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;

    this.audioCtx = new Ctor();
    const source = this.audioCtx.createMediaStreamSource(stream);
    this.analyser = this.audioCtx.createAnalyser();
    this.analyser.fftSize = FFT_SIZE;
    source.connect(this.analyser);

    const buf = new Uint8Array(this.analyser.frequencyBinCount);
    const tick = (): void => {
      if (!this.analyser) return;
      this.analyser.getByteTimeDomainData(buf);

      // RMS around the 128 midpoint, normalised so a loud voice reaches roughly 1.
      let sum = 0;
      for (const v of buf) { const d = (v - 128) / 128; sum += d * d; }
      const rms = Math.min(1, Math.sqrt(sum / buf.length) * 3);

      this.level.update(prev => prev * LEVEL_SMOOTHING + rms * (1 - LEVEL_SMOOTHING));
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  /** Maps a getUserMedia rejection to the four cases the UI words differently. */
  private classify(err: unknown): MediaError {
    const name = (err as { name?: string })?.name ?? '';
    if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
    if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'missing';
    if (name === 'NotReadableError' || name === 'AbortError') return 'busy';
    return 'unknown';
  }
}
