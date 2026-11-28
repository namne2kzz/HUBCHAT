import { TestBed } from '@angular/core/testing';
import { ServerHealthService } from './server-health.service';

/**
 * This decides whether the app admits it cannot reach the server. Too eager and a single flaky
 * request cries outage; too slow and a dead backend renders as an empty account, which is the
 * defect this service exists to fix.
 */
describe('ServerHealthService', () => {
  let svc: ServerHealthService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    svc = TestBed.inject(ServerHealthService);
  });

  it('starts reachable', () => {
    expect(svc.unreachable()).toBeFalse();
  });

  it('stays quiet below the threshold', () => {
    for (let i = 0; i < ServerHealthService.FailureThreshold - 1; i++) svc.recordFailure();
    expect(svc.unreachable()).toBeFalse();
  });

  it('reports unreachable once the threshold is reached', () => {
    for (let i = 0; i < ServerHealthService.FailureThreshold; i++) svc.recordFailure();
    expect(svc.unreachable()).toBeTrue();
  });

  it('needs the failures to be consecutive', () => {
    svc.recordFailure();
    svc.recordFailure();
    // One success in between means the server is answering, so the count starts over.
    svc.recordSuccess();
    svc.recordFailure();
    expect(svc.unreachable()).toBeFalse();
  });

  it('clears on the first success after an outage', () => {
    for (let i = 0; i < ServerHealthService.FailureThreshold + 2; i++) svc.recordFailure();
    expect(svc.unreachable()).toBeTrue();

    svc.recordSuccess();
    expect(svc.unreachable()).toBeFalse();
  });
});
