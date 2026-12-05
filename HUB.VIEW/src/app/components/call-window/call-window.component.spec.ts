import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { CallWindowComponent } from './call-window.component';
import { CallService } from '../../services/call.service';
import { MediaDevicesService } from '../../core/services/media-devices.service';
import { CallParticipant, CallRoom } from '../../models/call.model';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ConfigService } from '../../core/services/config.service';

/** Builds a participant with only the fields a test cares about spelled out. */
function person(over: Partial<CallParticipant> = {}): CallParticipant {
  return {
    userId: 'u1', name: 'Alice', avatarClass: 'bg-sky-700', avatarUrl: null, isLocal: false,
    micOn: true, cameraOn: false, screenSharing: false, speaking: false,
    audioLevel: 0, quality: 'good', handRaised: false, isHost: false, ...over,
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
    screenSharing: ReturnType<typeof signal<boolean>>;
    handRaised: ReturnType<typeof signal<boolean>>;
    isHost: ReturnType<typeof signal<boolean>>;
    setAudioHost: jasmine.Spy; switchDevice: jasmine.Spy;
    toggleMic: jasmine.Spy; toggleCamera: jasmine.Spy;
    toggleScreenShare: jasmine.Spy; toggleHand: jasmine.Spy;
    muteParticipant: jasmine.Spy; leave: jasmine.Spy;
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
      screenSharing: signal(false),
      handRaised: signal(false),
      isHost: signal(false),
      setAudioHost: jasmine.createSpy('setAudioHost'),
      switchDevice: jasmine.createSpy('switchDevice').and.resolveTo(undefined),
      toggleMic: jasmine.createSpy('toggleMic').and.resolveTo(undefined),
      toggleCamera: jasmine.createSpy('toggleCamera').and.resolveTo(undefined),
      toggleScreenShare: jasmine.createSpy('toggleScreenShare').and.resolveTo(undefined),
      toggleHand: jasmine.createSpy('toggleHand').and.resolveTo(undefined),
      muteParticipant: jasmine.createSpy('muteParticipant').and.resolveTo(undefined),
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
        // Reached by the invite picker; these specs never open it, so stubs are enough.
        provideHttpClient(), provideHttpClientTesting(),
        { provide: ConfigService, useValue: { apiBaseUrl: '', hubUrl: '', dashboardUrl: '' } },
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

  it('lets the person dismiss the message without leaving the call', () => {
    calls.error.set('Someone else started sharing, so your screen share stopped.');
    fixture.detectChanges();

    host().querySelector<HTMLButtonElement>('.cw-error-close')!.click();
    fixture.detectChanges();

    expect(calls.error()).toBeNull();
    expect(host().querySelector('.cw-error')).toBeNull();
    // Dismissing a message is not hanging up.
    expect(calls.leave).not.toHaveBeenCalled();
  });

  describe('video', () => {
    it('shows the avatar while nobody has a camera on', () => {
      expect(host().querySelector('.cw-video')).toBeNull();
      expect(host().querySelector('.cw-avatar')).not.toBeNull();
    });

    it('replaces the avatar with a video element once a track arrives', () => {
      calls.videoTracks.set({ 'me|camera': { attach: () => undefined, detach: () => [] } });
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
      calls.videoTracks.set({ 'me|camera': track, 'u1|camera': track });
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

  describe('screen share', () => {
    const track = (): unknown => ({ attach: () => undefined, detach: () => [] });

    it('gives a shared screen its own wide tile', () => {
      calls.videoTracks.set({ 'u1|screen_share': track() });
      calls.participants.set([person({ userId: 'u1', name: 'Alice' })]);
      fixture.detectChanges();

      const screen = host().querySelector('.cw-tile--screen');
      expect(screen).not.toBeNull();
      expect(screen?.textContent).toContain('Alice is sharing');
    });

    it('reads "You are sharing" on your own share, not "You is"', () => {
      calls.videoTracks.set({ 'me|screen_share': track() });
      fixture.detectChanges();

      expect(host().querySelector('.cw-tile--screen')?.textContent).toContain('You are sharing');
    });

    it('keeps the camera tile when the same person also shares a screen', () => {
      // The reason tracks are keyed by source: one identity, two live video tracks.
      calls.videoTracks.set({ 'me|camera': track(), 'me|screen_share': track() });
      fixture.detectChanges();

      expect(host().querySelectorAll('.cw-video').length).toBe(2);
      expect(host().querySelectorAll('.cw-tile--screen').length).toBe(1);
    });

    it('asks the service to toggle sharing', () => {
      const share = Array.from(host().querySelectorAll<HTMLButtonElement>('.cw-act'))
        .find(b => b.getAttribute('title')?.includes('Share screen'));

      share!.click();

      expect(calls.toggleScreenShare).toHaveBeenCalled();
    });

    it('marks who is sharing and who has a camera on in the People list', () => {
      calls.participants.set([
        person({ userId: 'me', name: 'Me', isLocal: true, screenSharing: true }),
        person({ userId: 'u1', name: 'Alice', cameraOn: true }),
        person({ userId: 'u2', name: 'Bob' }),
      ]);
      fixture.detectChanges();

      // The People button opens the panel these rows live in.
      const people = Array.from(host().querySelectorAll<HTMLButtonElement>('.cw-act'))
        .find(b => b.textContent?.includes('People'));
      people!.click();
      fixture.detectChanges();

      const flags = Array.from(host().querySelectorAll('.cw-person-flag'))
        .map(el => el.getAttribute('title'));
      expect(flags).toContain('Sharing their screen');
      expect(flags).toContain('Camera on');
      // Bob contributes neither, so he gets no marker.
      expect(flags.length).toBe(2);
    });

    it('shows a waving hand over the tile of whoever raised one', () => {
      calls.participants.set([
        person({ userId: 'me', name: 'Me', isLocal: true }),
        person({ userId: 'u1', name: 'Alice', handRaised: true }),
      ]);
      fixture.detectChanges();

      const hands = host().querySelectorAll('.cw-hand');
      expect(hands.length).toBe(1);
      expect(hands[0].getAttribute('title')).toBe('Alice raised their hand');
    });

    it('asks the service to raise and lower the hand', () => {
      const hand = Array.from(host().querySelectorAll<HTMLButtonElement>('.cw-act'))
        .find(b => b.textContent?.includes('Hand'));

      hand!.click();

      expect(calls.toggleHand).toHaveBeenCalled();
    });

    it('offers Mute only to a host, and never against yourself', () => {
      calls.participants.set([
        person({ userId: 'me', name: 'Me', isLocal: true, isHost: true }),
        person({ userId: 'u1', name: 'Alice' }),
        // Already muted: there is nothing for the request to do.
        person({ userId: 'u2', name: 'Bob', micOn: false }),
      ]);
      calls.isHost.set(true);
      fixture.detectChanges();

      const people = Array.from(host().querySelectorAll<HTMLButtonElement>('.cw-act'))
        .find(b => b.textContent?.includes('People'));
      people!.click();
      fixture.detectChanges();

      const labels = Array.from(host().querySelectorAll('.cw-person-mute'))
        .map(b => b.getAttribute('aria-label'));
      expect(labels).toEqual(['Mute Alice']);
    });

    it('offers no Mute at all when you are not the host', () => {
      calls.participants.set([
        person({ userId: 'me', name: 'Me', isLocal: true }),
        person({ userId: 'u1', name: 'Alice' }),
      ]);
      calls.isHost.set(false);
      fixture.detectChanges();

      const people = Array.from(host().querySelectorAll<HTMLButtonElement>('.cw-act'))
        .find(b => b.textContent?.includes('People'));
      people!.click();
      fixture.detectChanges();

      expect(host().querySelectorAll('.cw-person-mute').length).toBe(0);
    });

    it('offers to stop once sharing has started', () => {
      calls.screenSharing.set(true);
      fixture.detectChanges();

      const share = Array.from(host().querySelectorAll<HTMLButtonElement>('.cw-act'))
        .find(b => b.getAttribute('title')?.includes('Stop sharing'));
      expect(share).withContext('button should offer to stop').not.toBeUndefined();
      expect(share!.textContent).toContain('Stop');
    });
  });
});
