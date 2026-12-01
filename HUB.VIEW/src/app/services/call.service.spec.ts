import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { CallService } from './call.service';
import { ConfigService } from '../core/services/config.service';
import { RealtimeService } from './realtime.service';
import { CallPreviewChoice } from '../models/call.model';

/**
 * A failed call must not look like a call. The cases below are the ones where the service could
 * leave the UI believing it is connected — a refused token, a network that blocks WebRTC — plus
 * the teardown that stops a stale audio element outliving the call it belonged to.
 *
 * The SFU connection itself is not exercised here: Room needs real WebRTC, which Karma has no
 * peer for. What is pinned is everything around it.
 */
describe('CallService', () => {
  let svc: CallService;
  let http: HttpTestingController;
  let realtime: { ringChannel: jasmine.Spy; endCall: jasmine.Spy; declineCall: jasmine.Spy };

  const choice: CallPreviewChoice = {
    microphoneId: '', speakerId: '', cameraId: '', micMuted: false, cameraOff: true,
  };

  beforeEach(() => {
    realtime = {
      ringChannel: jasmine.createSpy('ringChannel').and.resolveTo(undefined),
      endCall: jasmine.createSpy('endCall').and.resolveTo(undefined),
      declineCall: jasmine.createSpy('declineCall').and.resolveTo(undefined),
    };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ConfigService, useValue: { apiBaseUrl: '/api/v1', hubUrl: '', dashboardUrl: '' } },
        { provide: RealtimeService, useValue: realtime },
      ],
    });

    svc = TestBed.inject(CallService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('starts idle', () => {
    expect(svc.state()).toBe('idle');
    expect(svc.room()).toBeNull();
    expect(svc.participants()).toEqual([]);
  });

  it('asks the server for a token before touching the SFU', async () => {
    const joined = svc.join('chan-1', 'Alice', 'direct', choice);

    const req = http.expectOne('/api/v1/calls/token');
    expect(req.request.method).toBe('POST');
    // The room name is the server's to decide; sending one from here would let a client pick it.
    expect(req.request.body).toEqual({ channelId: 'chan-1' });

    // A port nothing listens on: connect rejects at once, rather than hanging on a name that
    // never resolves. What this test asserts is the request above, not the connection.
    req.flush({ room: 'channel-x', token: 't', serverUrl: 'ws://127.0.0.1:1', maxParticipants: 20 });
    await joined;
  });

  it('reports a refused token as a permission problem, not a network one', async () => {
    const joined = svc.join('chan-1', 'Alice', 'direct', choice);
    http.expectOne('/api/v1/calls/token').flush({}, { status: 403, statusText: 'Forbidden' });
    await joined;

    expect(svc.state()).toBe('idle');
    expect(svc.error()).toContain('access');
    // Nothing half-built is left behind for the UI to render.
    expect(svc.room()).toBeNull();
  });

  it('does not ring the channel when the token is refused', async () => {
    const joined = svc.join('chan-1', 'Alice', 'direct', choice);
    http.expectOne('/api/v1/calls/token').flush({}, { status: 403, statusText: 'Forbidden' });
    await joined;

    // Ringing a call that never started leaves everyone else with a dead prompt.
    expect(realtime.ringChannel).not.toHaveBeenCalled();
  });

  it('blames the network when the SFU cannot be reached', async () => {
    const joined = svc.join('chan-1', 'Alice', 'direct', choice);
    // An unroutable URL: Room.connect rejects rather than hanging.
    http.expectOne('/api/v1/calls/token')
      .flush({ room: 'channel-x', token: 'bad', serverUrl: 'ws://127.0.0.1:1', maxParticipants: 20 });
    await joined;

    expect(svc.state()).toBe('idle');
    // STUN-only deployments fail exactly here on restricted networks, so the wording points there.
    expect(svc.error()).toContain('network');
    expect(svc.participants()).toEqual([]);
  });

  it('leaves cleanly when no call is running', async () => {
    await svc.leave();

    expect(svc.state()).toBe('idle');
    expect(realtime.endCall).not.toHaveBeenCalled();
  });

  it('clears attached audio elements on teardown', async () => {
    const host = document.createElement('div');
    host.appendChild(document.createElement('audio'));
    svc.setAudioHost(host);

    const joined = svc.join('chan-1', 'Alice', 'direct', choice);
    http.expectOne('/api/v1/calls/token')
      .flush({ room: 'channel-x', token: 'bad', serverUrl: 'ws://127.0.0.1:1', maxParticipants: 20 });
    await joined;

    // Left behind, these play nothing and pile up with every call.
    expect(host.childElementCount).toBe(0);
  });

  it('treats an absent participant list as unmuted rather than muted', () => {
    // Before anyone joins there is nothing to read; showing a muted icon would be a lie.
    expect(svc.micMuted()).toBeFalse();
  });

  it('is not in a call while idle', () => {
    expect(svc.inCall()).toBeFalse();
  });
});
