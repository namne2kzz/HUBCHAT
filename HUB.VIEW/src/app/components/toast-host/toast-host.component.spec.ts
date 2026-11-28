import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ToastHostComponent } from './toast-host.component';
import { ToastService } from '../../core/services/toast.service';

/**
 * The toast carries the undo for destructive actions, so the action firing exactly once — and the
 * toast disappearing on its own — is what keeps "Message deleted · Undo" honest.
 */
describe('ToastHostComponent', () => {
  let fixture: ComponentFixture<ToastHostComponent>;
  let svc: ToastService;

  beforeEach(async () => {
    jasmine.clock().install();
    await TestBed.configureTestingModule({ imports: [ToastHostComponent] }).compileComponents();
    fixture = TestBed.createComponent(ToastHostComponent);
    svc = TestBed.inject(ToastService);
    fixture.detectChanges();
  });

  afterEach(() => jasmine.clock().uninstall());

  const toasts = () => Array.from(fixture.nativeElement.querySelectorAll('.toast')) as HTMLElement[];

  it('renders nothing when there are no toasts', () => {
    expect(toasts().length).toBe(0);
  });

  it('shows the text and no action button for a plain toast', () => {
    svc.show('Copied link');
    fixture.detectChanges();
    expect(toasts().length).toBe(1);
    expect(toasts()[0].textContent).toContain('Copied link');
    expect(fixture.nativeElement.querySelector('.toast-action')).toBeNull();
  });

  it('runs the action once and closes the toast', () => {
    const undo = jasmine.createSpy('undo');
    svc.show('Message deleted', 'Undo', undo);
    fixture.detectChanges();

    (fixture.nativeElement.querySelector('.toast-action') as HTMLElement).click();
    fixture.detectChanges();

    expect(undo).toHaveBeenCalledTimes(1);
    expect(toasts().length).toBe(0);
  });

  it('auto-dismisses after the undo window without running the action', () => {
    const undo = jasmine.createSpy('undo');
    svc.show('Message deleted', 'Undo', undo);
    fixture.detectChanges();

    jasmine.clock().tick(ToastService.DurationMs + 1);
    fixture.detectChanges();

    expect(toasts().length).toBe(0);
    // The caller commits the delete when the window closes; the toast must not undo it for them.
    expect(undo).not.toHaveBeenCalled();
  });

  it('does not fire the action twice when the timer expires after an undo', () => {
    const undo = jasmine.createSpy('undo');
    const id = svc.show('Message deleted', 'Undo', undo);
    svc.runAction(id);
    jasmine.clock().tick(ToastService.DurationMs + 1);

    expect(undo).toHaveBeenCalledTimes(1);
  });

  it('stacks several toasts oldest first', () => {
    svc.show('First');
    svc.show('Second');
    fixture.detectChanges();
    expect(toasts().map(t => t.textContent?.trim())).toEqual(['First', 'Second']);
  });
});
