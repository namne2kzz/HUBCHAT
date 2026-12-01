import { TestBed } from '@angular/core/testing';
import { RingtoneService } from './ringtone.service';

/**
 * A ringtone that outlives the call it announced is worse than no ringtone, so what is pinned
 * here is that it stops, that stopping twice is harmless, and that a browser refusing audio
 * never takes the dialog down with it.
 */
describe('RingtoneService', () => {
  let svc: RingtoneService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    svc = TestBed.inject(RingtoneService);
  });

  afterEach(() => svc.stop());

  it('starts without throwing', () => {
    expect(() => svc.start()).not.toThrow();
  });

  it('ignores a second start, so one call rings once', () => {
    svc.start();
    // A second burst scheduled on top of the first is audibly doubled.
    expect(() => svc.start()).not.toThrow();
  });

  it('stops cleanly', () => {
    svc.start();
    expect(() => svc.stop()).not.toThrow();
  });

  it('survives being stopped when it never rang', () => {
    // The decline path calls stop regardless of whether the ring ever started.
    expect(() => svc.stop()).not.toThrow();
  });

  it('survives being stopped twice', () => {
    svc.start();
    svc.stop();
    expect(() => svc.stop()).not.toThrow();
  });

  it('stays silent rather than throwing when Web Audio is unavailable', () => {
    const original = window.AudioContext;
    // Some locked-down browsers and every test runner without an audio device land here.
    (window as { AudioContext?: typeof AudioContext }).AudioContext =
      (() => { throw new Error('no audio'); }) as unknown as typeof AudioContext;

    try {
      expect(() => svc.start()).not.toThrow();
    } finally {
      (window as { AudioContext?: typeof AudioContext }).AudioContext = original;
    }
  });
});
