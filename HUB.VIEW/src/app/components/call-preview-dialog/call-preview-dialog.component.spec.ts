import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { CallPreviewDialogComponent } from './call-preview-dialog.component';
import { MediaDevicesService } from '../../core/services/media-devices.service';
import { StorageService } from '../../core/services/storage.service';
import { MediaDeviceOption, MediaError } from '../../models/call.model';

/**
 * This dialog is the last point at which a bad microphone can be caught before someone is
 * disturbed, so the cases that matter are the unhappy ones: no device, a blocked prompt, and
 * a remembered choice that no longer exists.
 */
describe('CallPreviewDialogComponent', () => {
  let fixture: ComponentFixture<CallPreviewDialogComponent>;
  let media: {
    microphones: ReturnType<typeof signal<MediaDeviceOption[]>>;
    speakers: ReturnType<typeof signal<MediaDeviceOption[]>>;
    cameras: ReturnType<typeof signal<MediaDeviceOption[]>>;
    level: ReturnType<typeof signal<number>>;
    openMicrophone: jasmine.Spy;
    stopMicrophone: jasmine.Spy;
    openCamera: jasmine.Spy;
    stopCamera: jasmine.Spy;
    refreshDevices: jasmine.Spy;
    supported: boolean;
  };
  let store: Record<string, unknown>;

  /** Creates the component. `openResult` is what openMicrophone resolves to. */
  async function create(openResult: MediaError | null = null): Promise<void> {
    media = {
      microphones: signal<MediaDeviceOption[]>([]),
      speakers: signal<MediaDeviceOption[]>([]),
      cameras: signal<MediaDeviceOption[]>([]),
      level: signal(0),
      openMicrophone: jasmine.createSpy('openMicrophone').and.resolveTo(openResult),
      stopMicrophone: jasmine.createSpy('stopMicrophone'),
      // A real (track-less) MediaStream, because the template binds it to `srcObject`, which
      // rejects anything else outright.
      openCamera: jasmine.createSpy('openCamera').and.resolveTo(new MediaStream()),
      stopCamera: jasmine.createSpy('stopCamera'),
      refreshDevices: jasmine.createSpy('refreshDevices').and.resolveTo(undefined),
      supported: true,
    };
    store = {};

    TestBed.configureTestingModule({
      imports: [CallPreviewDialogComponent],
      providers: [
        { provide: MediaDevicesService, useValue: media },
        {
          provide: StorageService,
          useValue: {
            get: <T>(k: string): T | null => (store[k] as T) ?? null,
            set: <T>(k: string, v: T): void => { store[k] = v; },
            remove: (k: string): void => { delete store[k]; },
          },
        },
      ],
    });

    fixture = TestBed.createComponent(CallPreviewDialogComponent);
    fixture.componentRef.setInput('title', 'Alice Chen');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  /** Reads a protected member without widening the component's public surface. */
  function member<T>(name: string): T {
    return (fixture.componentInstance as unknown as Record<string, T>)[name];
  }

  const text = (): string => (fixture.nativeElement as HTMLElement).textContent ?? '';

  it('opens the microphone as soon as it appears', async () => {
    await create();
    expect(media.openMicrophone).toHaveBeenCalled();
  });

  it('releases the microphone when destroyed', async () => {
    await create();
    fixture.destroy();
    // Otherwise the browser keeps showing a recording indicator over a closed dialog.
    expect(media.stopMicrophone).toHaveBeenCalled();
  });

  it('tells the user how to fix a blocked microphone', async () => {
    await create('denied');
    expect(text()).toContain('site settings');
  });

  it('distinguishes a missing device from a blocked one', async () => {
    await create('missing');
    expect(text()).toContain('No microphone found');
  });

  it('names the app holding the device when it is busy', async () => {
    await create('busy');
    expect(text()).toContain('another app');
  });

  it('still lets the user join without a microphone', async () => {
    await create('missing');
    // Listening is a legitimate way to attend; refusing entry would be worse than silence.
    expect(member<() => boolean>('canJoin')()).toBeTrue();
  });

  it('reads the meter as zero while muted', async () => {
    await create();
    media.level.set(0.9);
    member<{ set: (v: boolean) => void }>('micMuted').set(true);
    fixture.detectChanges();

    expect(member<() => number>('meterValue')()).toBe(0);
  });

  it('lights segments in proportion to the level', async () => {
    await create();
    media.level.set(0.5);
    fixture.detectChanges();

    const lit = member<() => boolean[]>('segments')().filter(Boolean).length;
    expect(lit).toBe(6);
  });

  it('restores the devices used last time', async () => {
    await create();
    fixture.destroy();

    store['hub_call_devices'] = { microphoneId: 'mic-2', speakerId: 'spk-1', micMuted: true };
    fixture = TestBed.createComponent(CallPreviewDialogComponent);
    fixture.componentRef.setInput('title', 'Alice Chen');
    fixture.detectChanges();
    await fixture.whenStable();

    expect(media.openMicrophone).toHaveBeenCalledWith('mic-2');
    expect(member<() => boolean>('micMuted')()).toBeTrue();
  });

  it('remembers the choice when the user joins', async () => {
    await create();
    member<{ set: (v: string) => void }>('micId').set('mic-9');
    member<{ set: (v: boolean) => void }>('micMuted').set(true);

    let emitted: { microphoneId: string; micMuted: boolean } | undefined;
    fixture.componentInstance.join.subscribe(c => { emitted = c; });
    member<() => void>('confirm').call(fixture.componentInstance);

    expect(emitted?.microphoneId).toBe('mic-9');
    expect(emitted?.micMuted).toBeTrue();
    expect(store['hub_call_devices']).toEqual(
      jasmine.objectContaining({ microphoneId: 'mic-9', micMuted: true }),
    );
  });

  it('joins with the camera off while video is unbuilt', async () => {
    await create();
    let emitted: { cameraOff: boolean } | undefined;
    fixture.componentInstance.join.subscribe(c => { emitted = c; });
    member<() => void>('confirm').call(fixture.componentInstance);

    expect(emitted?.cameraOff).toBeTrue();
  });

  it('hides the speaker picker where the browser exposes no outputs', async () => {
    await create();
    // Firefox and Safari list none; an empty dropdown would look broken.
    expect(member<() => boolean>('canPickSpeaker')()).toBeFalse();

    media.speakers.set([{ id: 's1', label: 'Speakers' }]);
    fixture.detectChanges();
    expect(member<() => boolean>('canPickSpeaker')()).toBeTrue();
  });

  it('closes on Escape', async () => {
    await create();
    let closed = false;
    fixture.componentInstance.closed.subscribe(() => { closed = true; });

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(closed).toBeTrue();
  });

  /**
   * The grip is the only way to change the dialog's size, so its limits matter: too small and
   * the two columns stop fitting, too large and the grip itself lands off screen with no way back.
   */
  describe('corner resize', () => {
    /** Drags the grip by the given offset and returns the resulting size. */
    const drag = (dx: number, dy: number): { w: number; h: number } | null => {
      const grip = (fixture.nativeElement as HTMLElement).querySelector('.cp-resize') as HTMLElement;
      grip.setPointerCapture = (): void => { /* not implemented in the test DOM */ };
      grip.dispatchEvent(new PointerEvent('pointerdown', { clientX: 500, clientY: 400, bubbles: true }));
      grip.dispatchEvent(new PointerEvent('pointermove', { clientX: 500 + dx, clientY: 400 + dy }));
      grip.dispatchEvent(new PointerEvent('pointerup', {}));
      return member<() => { w: number; h: number } | null>('size')();
    };

    it('grows the dialog when dragged out', async () => {
      await create();
      const size = drag(200, 150);
      expect(size).not.toBeNull();
      expect(size!.w).toBeGreaterThan(560);
    });

    it('never shrinks below the point where the two columns stop fitting', async () => {
      await create();
      const size = drag(-5000, -5000);
      expect(size!.w).toBe(560);
      expect(size!.h).toBe(420);
    });

    it('never grows past the viewport, which would hide the grip itself', async () => {
      await create();
      const size = drag(9000, 9000);
      // The minimum wins on a window too short to hold it, so compare against both bounds.
      expect(size!.w).toBeLessThanOrEqual(Math.max(560, window.innerWidth - 24));
      expect(size!.h).toBeLessThanOrEqual(Math.max(420, window.innerHeight - 24));
    });

    it('remembers the size for the next call', async () => {
      await create();
      drag(120, 90);
      expect(store['hub_call_preview_size']).toEqual(member<() => unknown>('size')());
    });

    it('does not close the dialog when a drag ends on the backdrop', async () => {
      await create();
      let closed = false;
      fixture.componentInstance.closed.subscribe(() => { closed = true; });

      const grip = (fixture.nativeElement as HTMLElement).querySelector('.cp-resize') as HTMLElement;
      grip.setPointerCapture = (): void => { /* not implemented in the test DOM */ };
      grip.dispatchEvent(new PointerEvent('pointerdown', { clientX: 500, clientY: 400, bubbles: true }));

      const overlay = (fixture.nativeElement as HTMLElement).querySelector('.cp-overlay') as HTMLElement;
      overlay.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(closed).toBeFalse();
    });
  });

  describe('camera', () => {
    it('starts with the camera off and opens no device', async () => {
      await create();

      expect(member<() => boolean>('cameraOff')()).toBeTrue();
      expect(media.openCamera).not.toHaveBeenCalled();
      expect(text()).toContain('Your camera is off');
    });

    /** Clicks the camera button on the stage bar and lets the open settle. */
    async function clickCamera(): Promise<void> {
      const buttons = Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.cp-round'));
      // Second round button on the stage bar: mic first, then camera.
      buttons[1].click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    }

    it('opens the camera and shows the preview once turned on', async () => {
      await create();

      await clickCamera();

      expect(media.openCamera).toHaveBeenCalled();
      expect((fixture.nativeElement as HTMLElement).querySelector('.cp-preview')).not.toBeNull();
    });

    it('falls back to off when the camera is refused, and says why', async () => {
      await create();
      media.openCamera.and.resolveTo('denied');

      await clickCamera();

      // A button left showing "on" over a black stage is the thing to avoid here.
      expect(member<() => boolean>('cameraOff')()).toBeTrue();
      expect(text()).toContain('Camera blocked');
    });

    it('joins with the camera choice it was left on', async () => {
      await create();
      let choice: { cameraOff: boolean } | undefined;
      fixture.componentInstance.join.subscribe(c => { choice = c; });

      // Through the button rather than the method, so `this` is the component.
      (fixture.nativeElement as HTMLElement)
        .querySelector<HTMLButtonElement>('.btn-primary')!.click();

      expect(choice?.cameraOff).toBeTrue();
    });
  });
});
