import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { CallWindowComponent } from './call-window.component';
import { CallService } from '../../services/call.service';
import { MediaDevicesService } from '../../core/services/media-devices.service';
import { CallParticipant, CallRoom } from '../../models/call.model';

/** Builds a participant with only the fields a test cares about spelled out. */
function person(over: Partial<CallParticipant> = {}): CallParticipant {
  return {
    userId: 'u1', name: 'Alice', avatarClass: 'bg-sky-700', avatarUrl: null, isLocal: false,
    micOn: true, cameraOn: false, screenSharing: false, speaking: false,
    audioLevel: 0, quality: 'good', ...over,
  };
}

/**
 * What is pinned here is what the window promises the person in the call: that the headcount
 * is the real one, that a device chosen in Settings reaches the room rather than only the
 * dropdown, and that the audio host survives the panel opening and closing.
 */
describe('CallWindowComponent', () => {
  let fixture: ComponentFixture<CallWindowComponent>;
  let calls: {
    room: ReturnType<typeof signal<CallRoom | null>>;
    participants: ReturnType<typeof signal<CallParticipant[]>>;
    state: ReturnType<typeof signal<string>>;
    micMuted: ReturnType<typeof signal<boolean>>;
    error: ReturnType<typeof signal<string | null>>;
    minimised: ReturnType<typeof signal<boolean>>;
    videoTracks: ReturnType<typeof signal<Record<string, unknown>>>;
    setAudioHost: jasmine.Spy; switchDevice: jasmine.Spy;
    toggleMic: jasmine.Spy; toggleCamera: jasmine.Spy; leave: jasmine.Spy;
  };
  let media: { microphones: ReturnType<typeof signal>; speakers: ReturnType<typeof signal>; refreshDevices: jasmine.Spy };

  beforeEach(async () => {
    calls = {
      room: signal<CallRoom | null>({ id: 'r1', kind: 'direct', channelId: 'c1', title: 'Alice' }),
      participants: signal<CallParticipant[]>([person({ userId: 'me', name: 'Me', isLocal: true })]),
      state: signal('connected'),
      micMuted: signal(false),
      error: signal<string | null>(null),
      minimised: signal(false),
      videoTracks: signal<Record<string, unknown>>({}),
      setAudioHost: jasmine.createSpy('setAudioHost'),
      switchDevice: jasmine.createSpy('switchDevice').and.resolveTo(undefined),
      toggleMic: jasmine.createSpy('toggleMic').and.resolveTo(undefined),
      toggleCamera: jasmine.createSpy('toggleCamera').and.resolveTo(undefined),
      leave: jasmine.createSpy('leave').and.resolveTo(undefined),
    };
    media = {
      microphones: signal([{ id: 'mic-a', label: 'Headset' }, { id: 'mic-b', label: 'Webcam' }]),
      speakers: signal([{ id: 'spk-a', label: 'Speakers' }]),
      refreshDevices: jasmine.createSpy('refreshDevices').and.resolveTo(undefined),
    };

    await TestBed.configureTestingModule({
      imports: [CallWindowComponent],
      providers: [
        { provide: CallService, useValue: calls },
        { provide: MediaDevicesService, useValue: media },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CallWindowComponent);
    fixture.detectChanges();
  });

  const host = (): HTMLElement => fixture.nativeElement as HTMLElement;

  it('hands the service an audio host as soon as it renders', () => {
    // Remote audio has nowhere to play until this happens, and it must happen before the
    // first track arrives rather than when the panel is opened.
    expect(calls.setAudioHost).toHaveBeenCalled();
    expect(calls.setAudioHost.calls.mostRecent().args[0]).toBeTruthy();
  });

  it('counts everyone in the call, local user included', () => {
    calls.participants.set([person({ userId: 'me', isLocal: true }), person({ userId: 'u2' })]);
    fixture.detectChanges();

    expect(host().querySelector('.cw-act-count')?.textContent?.trim()).toBe('2');
  });

  it('shows no panel until one is asked for', () => {
    expect(host().querySelector('.cw-panel')).toBeNull();
  });

  it('lists everyone when People is opened', () => {
    calls.participants.set([person({ userId: 'me', name: 'Me', isLocal: true }), person({ userId: 'u2', name: 'Bob' })]);
    fixture.detectChanges();
    host().querySelectorAll<HTMLButtonElement>('.cw-act')[0].click();
    fixture.detectChanges();

    const names = Array.from(host().querySelectorAll(".cw-person-name")).map(n => n.textContent?.trim());
    expect(names.length).toBe(2);
    expect(names.join(' ')).toContain('Bob');
  });

  it('refreshes devices when Settings opens, because labels are blank before a grant', () => {
    host().querySelectorAll<HTMLButtonElement>('.cw-act')[1].click();
    fixture.detectChanges();

    expect(media.refreshDevices).toHaveBeenCalled();
  });

  it('closes a panel when its own button is pressed again', () => {
    const people = host().querySelectorAll<HTMLButtonElement>('.cw-act')[0];
    people.click();
    fixture.detectChanges();
    expect(host().querySelector('.cw-panel')).not.toBeNull();

    people.click();
    fixture.detectChanges();
    expect(host().querySelector('.cw-panel')).toBeNull();
  });

  it('applies a microphone chosen in Settings to the live room', () => {
    host().querySelectorAll<HTMLButtonElement>('.cw-act')[1].click();
    fixture.detectChanges();

    // Index 1 is the second device; -1 would be the system default.
    (fixture.componentInstance as unknown as { onMicPicked(i: number): void }).onMicPicked(1);

    // Changing only the dropdown would leave the call on the old microphone.
    expect(calls.switchDevice).toHaveBeenCalledWith('audioinput', 'mic-b');
  });

  it('does not switch away from the system default', () => {
    (fixture.componentInstance as unknown as { onSpeakerPicked(i: number): void }).onSpeakerPicked(-1);

    // There is no device id to switch to, and passing an empty one throws in the SDK.
    expect(calls.switchDevice).not.toHaveBeenCalled();
  });

  it('renders nothing at all when there is no call', () => {
    calls.room.set(null);
    fixture.detectChanges();

    expect(host().querySelector('.cw-screen')).toBeNull();
    expect(host().querySelector('.cw-bar')).toBeNull();
  });

  it('keeps the audio host mounted while minimised', () => {
    (fixture.componentInstance as unknown as { minimised: { set(v: boolean): void } }).minimised.set(true);
    fixture.detectChanges();

    // The host sits outside every @if for exactly this reason: a minimise must not stop audio.
    expect(host().querySelector('.cw-audio')).not.toBeNull();
    expect(host().querySelector('.cw-bar')).not.toBeNull();
  });

  it('shows an error where the person can see it', () => {
    calls.error.set('Could not connect.');
    fixture.detectChanges();

    expect(host().querySelector('.cw-error')?.textContent).toContain('Could not connect');
  });

  describe('video', () => {
    it('shows the avatar while nobody has a camera on', () => {
      expect(host().querySelector('.cw-video')).toBeNull();
      expect(host().querySelector('.cw-avatar')).not.toBeNull();
    });

    it('replaces the avatar with a video element once a track arrives', () => {
      calls.videoTracks.set({ me: { attach: () => undefined, detach: () => [] } });
      fixture.detectChanges();

      expect(host().querySelector('.cw-video')).not.toBeNull();
      expect(host().querySelector('.cw-avatar')).toBeNull();
    });

    it('mirrors your own picture but not other people’s', () => {
      calls.participants.set([
        person({ userId: 'me', name: 'Me', isLocal: true }),
        person({ userId: 'u1', name: 'Alice' }),
      ]);
      const track = { attach: () => undefined, detach: () => [] };
      calls.videoTracks.set({ me: track, u1: track });
      fixture.detectChanges();

      const videos = Array.from(host().querySelectorAll('.cw-video'));
      expect(videos.length).toBe(2);
      expect(videos[0].classList).toContain('cw-video--mirror');
      expect(videos[1].classList).not.toContain('cw-video--mirror');
    });

    it('asks the service to toggle the camera', () => {
      const camera = Array.from(host().querySelectorAll<HTMLButtonElement>('.cw-act'))
        .find(b => b.textContent?.includes('Camera'));

      camera!.click();

      expect(calls.toggleCamera).toHaveBeenCalled();
    });
  });
});
