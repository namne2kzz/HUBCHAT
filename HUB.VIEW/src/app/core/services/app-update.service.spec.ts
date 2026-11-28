import { TestBed } from '@angular/core/testing';
import { ApplicationRef } from '@angular/core';
import { SwUpdate, VersionEvent } from '@angular/service-worker';
import { Subject, of } from 'rxjs';
import { AppUpdateService } from './app-update.service';
import { ToastService } from './toast.service';

/** Counts reloads instead of performing one — a real reload tears down the Karma run. */
class TestableAppUpdateService extends AppUpdateService {
  reloads = 0;
  protected override reload(): void { this.reloads++; }
}

/**
 * A missed update offer means the user keeps running a stale build, so the offer has to repeat.
 * An offer that repeats after it was taken means a toast appears over a page that is already
 * reloading. Both are covered here.
 */
describe('AppUpdateService', () => {
  let versions: Subject<VersionEvent>;
  let updates: { isEnabled: boolean; versionUpdates: Subject<VersionEvent>; checkForUpdate: jasmine.Spy; activateUpdate: jasmine.Spy };
  let toasts: ToastService;
  let svc: TestableAppUpdateService;

  /** Builds the service. The clock must already be installed, or its timers stay real. */
  function create(enabled = true): void {
    versions = new Subject<VersionEvent>();
    updates = {
      isEnabled: enabled,
      versionUpdates: versions,
      checkForUpdate: jasmine.createSpy('checkForUpdate').and.resolveTo(true),
      activateUpdate: jasmine.createSpy('activateUpdate').and.resolveTo(true),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: SwUpdate, useValue: updates },
        TestableAppUpdateService,
      ],
    });
    // The real ApplicationRef is needed (Angular's change-detection scheduler reads it), so
    // only isStable is replaced — a fake whole object breaks the scheduler's own constructor.
    Object.defineProperty(TestBed.inject(ApplicationRef), 'isStable', {
      configurable: true,
      get: () => of(true),
    });
    toasts = TestBed.inject(ToastService);
    svc = TestBed.inject(TestableAppUpdateService);
  }

  beforeEach(() => jasmine.clock().install());
  afterEach(() => jasmine.clock().uninstall());

  it('does nothing when the service worker is disabled', () => {
    create(false);
    svc.start();
    versions.next({ type: 'VERSION_READY' } as VersionEvent);
    expect(toasts.toasts().length).toBe(0);
    expect(updates.checkForUpdate).not.toHaveBeenCalled();
  });

  it('checks for an update once the app is stable', () => {
    create();
    svc.start();
    expect(updates.checkForUpdate).toHaveBeenCalled();
  });

  it('offers a reload when a new version is ready', () => {
    create();
    svc.start();
    versions.next({ type: 'VERSION_READY' } as VersionEvent);

    const [toast] = toasts.toasts();
    expect(toast.text).toContain('new version');
    expect(toast.actionLabel).toBe('Reload');
  });

  it('offers again after the toast expires unanswered', () => {
    create();
    svc.start();
    versions.next({ type: 'VERSION_READY' } as VersionEvent);

    // The toast self-dismisses at 4s; the user never saw it.
    jasmine.clock().tick(ToastService.DurationMs + 1);
    expect(toasts.toasts().length).toBe(0);

    // The reminder waits a full quiet minute after the toast closed.
    jasmine.clock().tick(59_000);
    expect(toasts.toasts().length).toBe(0);

    jasmine.clock().tick(1_000);
    expect(toasts.toasts().length).toBe(1);
  });

  it('stops offering once the user accepts', () => {
    create();
    svc.start();
    versions.next({ type: 'VERSION_READY' } as VersionEvent);

    toasts.runAction(toasts.toasts()[0].id);
    expect(updates.activateUpdate).toHaveBeenCalled();

    jasmine.clock().tick(60_000 * 5);
    expect(toasts.toasts().length).toBe(0);
  });

  it('reloads when the new version fails to install', () => {
    create();
    svc.start();
    // A half-written cache cannot be repaired in place, and the app would keep failing to boot.
    versions.next({ type: 'VERSION_INSTALLATION_FAILED' } as VersionEvent);
    expect(svc.reloads).toBe(1);
    expect(toasts.toasts().length).toBe(0);
  });

  it('ignores a second VERSION_READY while an offer is already up', () => {
    create();
    svc.start();
    versions.next({ type: 'VERSION_READY' } as VersionEvent);
    versions.next({ type: 'VERSION_READY' } as VersionEvent);
    expect(toasts.toasts().length).toBe(1);
  });
});
