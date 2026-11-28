import { TestBed } from '@angular/core/testing';
import { DOCUMENT } from '@angular/common';
import { KeyboardInsetService } from './keyboard-inset.service';

/**
 * The inset is what keeps the composer above the on-screen keyboard. If it over-reports, a gap
 * opens under the composer; if it under-reports, the keyboard covers the thing being typed into.
 * Both are invisible on a desktop browser, which is why they are tested here rather than by hand.
 */
describe('KeyboardInsetService', () => {
  /** A fake window + document whose visualViewport the test drives. */
  const setup = (vv: Partial<VisualViewport> | null, innerHeight = 800) => {
    const listeners: Record<string, (() => void)[]> = {};
    const root = { style: { setProperty: jasmine.createSpy('setProperty') } };
    // Augmented in place, not spread into a copy: a test that mutates vv.height after setup
    // (to simulate the keyboard opening) must change the object the service actually reads.
    const viewport = vv && Object.assign(vv, {
      addEventListener: (type: string, fn: () => void) => {
        (listeners[type] ??= []).push(fn);
      },
    });
    const doc = {
      documentElement: root,
      defaultView: { visualViewport: viewport ?? undefined, innerHeight },
    } as unknown as Document;

    TestBed.configureTestingModule({ providers: [{ provide: DOCUMENT, useValue: doc }] });
    return {
      service: TestBed.inject(KeyboardInsetService),
      setProperty: root.style.setProperty,
      fire: (type: string) => listeners[type]?.forEach(fn => fn()),
    };
  };

  afterEach(() => TestBed.resetTestingModule());

  it('reports no inset when the viewport fills the window (keyboard closed)', () => {
    const { service, setProperty } = setup({ height: 800, offsetTop: 0 });
    service.start();
    expect(setProperty).toHaveBeenCalledWith('--kb-inset', '0px');
  });

  it('reports the hidden height when the keyboard is open', () => {
    const { service, setProperty } = setup({ height: 500, offsetTop: 0 });
    service.start();
    expect(setProperty).toHaveBeenCalledWith('--kb-inset', '300px');
  });

  it('subtracts offsetTop so a page scrolled to the focused field is not double-counted', () => {
    // 800 - 500 - 120 = 180: without offsetTop this would over-report as 300px.
    const { service, setProperty } = setup({ height: 500, offsetTop: 120 });
    service.start();
    expect(setProperty).toHaveBeenCalledWith('--kb-inset', '180px');
  });

  it('never reports a negative inset', () => {
    const { service, setProperty } = setup({ height: 900, offsetTop: 0 });
    service.start();
    expect(setProperty).toHaveBeenCalledWith('--kb-inset', '0px');
  });

  it('updates when the visual viewport resizes', () => {
    const vv = { height: 800, offsetTop: 0 };
    const { service, setProperty, fire } = setup(vv);
    service.start();
    vv.height = 500;
    fire('resize');
    expect(setProperty).toHaveBeenCalledWith('--kb-inset', '300px');
  });

  it('does nothing where VisualViewport is missing (older browsers, SSR)', () => {
    const { service, setProperty } = setup(null);
    expect(() => service.start()).not.toThrow();
    expect(setProperty).not.toHaveBeenCalled();
  });

  it('only subscribes once however often start() is called', () => {
    const vv = { height: 800, offsetTop: 0 };
    const { service, setProperty, fire } = setup(vv);
    service.start();
    service.start();
    setProperty.calls.reset();
    vv.height = 600;
    fire('resize');
    expect(setProperty).toHaveBeenCalledTimes(1);
  });
});
