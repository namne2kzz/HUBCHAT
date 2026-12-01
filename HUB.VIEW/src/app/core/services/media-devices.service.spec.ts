import { TestBed } from '@angular/core/testing';
import { MediaDevicesService } from './media-devices.service';

/**
 * The four getUserMedia rejections need four different sentences on screen — "blocked" and
 * "in use by another app" send the user to different places — so the mapping is asserted
 * rather than assumed.
 */
describe('MediaDevicesService', () => {
  let svc: MediaDevicesService;
  let originalMedia: MediaDevices | undefined;

  /** Installs a fake MediaDevices. Passing an Error makes getUserMedia reject with it. */
  function fakeMedia(devices: Partial<MediaDeviceInfo>[], result: MediaStream | Error): void {
    const md = {
      getUserMedia: () => (result instanceof Error ? Promise.reject(result) : Promise.resolve(result)),
      enumerateDevices: () => Promise.resolve(devices as MediaDeviceInfo[]),
    };
    Object.defineProperty(navigator, 'mediaDevices', { value: md, configurable: true });
  }

  /**
   * A real MediaStream carrying a silent generated track, with stop() counted.
   *
   * A plain object will not do: the service feeds the stream to a real AudioContext, which
   * rejects anything that is not genuinely a MediaStream.
   */
  function realStream(): { stream: MediaStream; stopped: () => number } {
    const ctx = new AudioContext();
    const dest = ctx.createMediaStreamDestination();
    const stream = dest.stream;
    let stopped = 0;
    for (const t of stream.getTracks()) {
      const original = t.stop.bind(t);
      t.stop = (): void => { stopped++; original(); };
    }
    contexts.push(ctx);
    return { stream, stopped: () => stopped };
  }

  /** AudioContexts opened by the helper above, closed after each test. */
  let contexts: AudioContext[] = [];

  beforeEach(() => {
    contexts = [];
    originalMedia = navigator.mediaDevices;
    TestBed.configureTestingModule({});
    svc = TestBed.inject(MediaDevicesService);
  });

  afterEach(() => {
    svc.stopMicrophone();
    for (const c of contexts) void c.close().catch(() => { /* already closed */ });
    Object.defineProperty(navigator, 'mediaDevices', { value: originalMedia, configurable: true });
  });

  describe('error mapping', () => {
    const cases: [string, string][] = [
      ['NotAllowedError', 'denied'],
      ['SecurityError', 'denied'],
      ['NotFoundError', 'missing'],
      ['OverconstrainedError', 'missing'],
      ['NotReadableError', 'busy'],
      ['AbortError', 'busy'],
      ['TypeError', 'unknown'],
    ];

    for (const [name, expected] of cases) {
      it(`maps ${name} to "${expected}"`, async () => {
        const err = new Error('nope');
        err.name = name;
        fakeMedia([], err);

        expect(await svc.openMicrophone()).toBe(expected as never);
      });
    }
  });

  it('reports unknown when the browser cannot capture at all', async () => {
    Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true });
    expect(await svc.openMicrophone()).toBe('unknown');
  });

  it('lists devices by kind after a successful open', async () => {
    fakeMedia(
      [
        { kind: 'audioinput', deviceId: 'm1', label: 'Headset' },
        { kind: 'audiooutput', deviceId: 's1', label: 'Speakers' },
        { kind: 'videoinput', deviceId: 'c1', label: 'Webcam' },
      ],
      realStream().stream,
    );

    expect(await svc.openMicrophone()).toBeNull();
    expect(svc.microphones()).toEqual([{ id: 'm1', label: 'Headset' }]);
    expect(svc.speakers()).toEqual([{ id: 's1', label: 'Speakers' }]);
    expect(svc.cameras()).toEqual([{ id: 'c1', label: 'Webcam' }]);
  });

  it('names unlabelled devices rather than showing a blank option', async () => {
    // Before permission is granted browsers return empty labels; an empty dropdown entry is
    // unpickable, so each gets a numbered name.
    fakeMedia(
      [
        { kind: 'audioinput', deviceId: 'a', label: '' },
        { kind: 'audioinput', deviceId: 'b', label: '' },
      ],
      realStream().stream,
    );

    await svc.openMicrophone();
    expect(svc.microphones().map(d => d.label)).toEqual(['Microphone 1', 'Microphone 2']);
  });

  it('releases the previous microphone when another is opened', async () => {
    const first = realStream();
    fakeMedia([], first.stream);
    await svc.openMicrophone('a');

    fakeMedia([], realStream().stream);
    await svc.openMicrophone('b');

    // A microphone left open keeps the browser's recording indicator lit.
    expect(first.stopped()).toBe(1);
  });

  it('releases the microphone on stop', async () => {
    const s = realStream();
    fakeMedia([], s.stream);
    await svc.openMicrophone();

    svc.stopMicrophone();
    expect(s.stopped()).toBe(1);
    expect(svc.level()).toBe(0);
  });

  it('survives a stop with nothing open', () => {
    expect(() => svc.stopMicrophone()).not.toThrow();
  });

  it('leaves the device lists alone when a failed open cannot enumerate', async () => {
    const err = new Error('no');
    err.name = 'NotAllowedError';
    fakeMedia([{ kind: 'audioinput', deviceId: 'x', label: 'X' }], err);

    await svc.openMicrophone();
    // Enumeration runs only after a grant — a denied prompt must not populate the picker.
    expect(svc.microphones()).toEqual([]);
  });
});
