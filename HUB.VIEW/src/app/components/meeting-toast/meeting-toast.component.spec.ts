import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DisplayTimezoneService } from '../../services/display-timezone.service';
import { NotificationType, type NotificationDto } from '../../models/notification.model';
import { MeetingToastComponent } from './meeting-toast.component';

/**
 * The card exists because a bell badge is easy to miss, so what is pinned here is that the
 * join path reaches the host and that dismissing is not mistaken for acting on it.
 */
describe('MeetingToastComponent', () => {
  let fixture: ComponentFixture<MeetingToastComponent>;

  const reminder = (over: Partial<NotificationDto> = {}): NotificationDto => ({
    id: 'n1', type: NotificationType.EventReminder, sourceId: 'e1', channelId: 'c1',
    byUserId: null, preview: 'Sprint review', isRead: false,
    createdAt: new Date().toISOString(), occursAtUtc: '2026-12-04T09:00:00Z', ...over,
  });

  function mount(n: NotificationDto): void {
    fixture = TestBed.createComponent(MeetingToastComponent);
    fixture.componentRef.setInput('reminder', n);
    fixture.detectChanges();
  }

  const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const button = (label: string): HTMLButtonElement | undefined =>
    Array.from(host().querySelectorAll('button')).find(b => b.textContent?.trim() === label);

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MeetingToastComponent],
      providers: [{
        provide: DisplayTimezoneService,
        useValue: { formatInstant: (iso: string) => `at ${iso}` } as unknown as DisplayTimezoneService,
      }],
    });
  });

  it('shows what the meeting is and when it starts', () => {
    mount(reminder());
    const text = host().textContent ?? '';
    expect(text).toContain('Sprint review');
    expect(text).toContain('2026-12-04T09:00:00Z');
  });

  it('offers Join for a meeting', () => {
    mount(reminder());
    let joined: NotificationDto | undefined;
    fixture.componentInstance.join.subscribe(n => { joined = n; });

    button('Join')!.click();

    expect(joined?.channelId).toBe('c1');
  });

  it('offers no Join for a personal event, which has nowhere to meet', () => {
    mount(reminder({ channelId: null }));
    expect(button('Join')).toBeUndefined();
    // The card still appears: the reminder itself is the point.
    expect(host().textContent).toContain('Sprint review');
  });

  it('emits the id when dismissed', () => {
    mount(reminder());
    let dismissed: string | undefined;
    fixture.componentInstance.dismissed.subscribe(id => { dismissed = id; });

    button('Dismiss')!.click();

    expect(dismissed).toBe('n1');
  });

  it('omits the time when the reminder carries none', () => {
    mount(reminder({ occursAtUtc: null }));
    expect(host().querySelector('.mt-when')).toBeNull();
  });

  describe('hiding itself', () => {
    beforeEach(() => jasmine.clock().install());
    afterEach(() => jasmine.clock().uninstall());

    it('goes on its own after twelve seconds', () => {
      mount(reminder());
      let dismissed: string | undefined;
      fixture.componentInstance.dismissed.subscribe(id => { dismissed = id; });

      jasmine.clock().tick(11_900);
      expect(dismissed).toBeUndefined();

      jasmine.clock().tick(200);
      expect(dismissed).toBe('n1');
    });

    it('stays while the pointer is on it', () => {
      mount(reminder());
      let dismissed: string | undefined;
      fixture.componentInstance.dismissed.subscribe(id => { dismissed = id; });

      host().querySelector('.mt-card')!.dispatchEvent(new MouseEvent('mouseenter'));
      jasmine.clock().tick(20_000);

      // Vanishing under the cursor would take the Join button with it.
      expect(dismissed).toBeUndefined();
    });

    it('resumes the countdown once the pointer leaves', () => {
      mount(reminder());
      let dismissed: string | undefined;
      fixture.componentInstance.dismissed.subscribe(id => { dismissed = id; });

      const card = host().querySelector('.mt-card')!;
      card.dispatchEvent(new MouseEvent('mouseenter'));
      jasmine.clock().tick(20_000);
      card.dispatchEvent(new MouseEvent('mouseleave'));
      jasmine.clock().tick(12_100);

      expect(dismissed).toBe('n1');
    });
  });
});
