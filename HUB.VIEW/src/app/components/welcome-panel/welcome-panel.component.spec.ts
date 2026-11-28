import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { WelcomePanelComponent } from './welcome-panel.component';
import { ChannelService } from '../../services/channel.service';
import { NotificationService } from '../../services/notification.service';
import { ChannelDto, ChannelType } from '../../models/channel.model';
import { NotificationDto, NotificationType } from '../../models/notification.model';

/**
 * This screen's whole job is to say what needs attention. Picking the wrong "next" event, or
 * claiming someone is caught up while a mention is waiting, is worse than showing nothing.
 */
describe('WelcomePanelComponent', () => {
  let fixture: ComponentFixture<WelcomePanelComponent>;
  let component: WelcomePanelComponent;
  let channelSvc: ChannelService;
  let notifSvc: NotificationService;

  const channel = (id: string, name: string): ChannelDto => ({
    id, name, slug: name, type: ChannelType.Public, workspaceId: 'w1',
    memberCount: 3, isPrivate: false, isMember: true, createdAt: '2026-11-01T00:00:00Z',
  } as ChannelDto);

  const notif = (over: Partial<NotificationDto>): NotificationDto => ({
    id: 'n1', type: NotificationType.Mention, sourceId: null, channelId: 'c1', byUserId: 'u2',
    preview: 'hello', isRead: false, createdAt: '2026-11-24T09:00:00Z', occursAtUtc: null,
    ...over,
  });

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [WelcomePanelComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(WelcomePanelComponent);
    component = fixture.componentInstance;
    channelSvc = TestBed.inject(ChannelService);
    notifSvc = TestBed.inject(NotificationService);
  });

  /** Reaches the protected computeds the template drives. */
  const inner = () => component as unknown as {
    mentions: () => NotificationDto[];
    unreadChannels: () => ChannelDto[];
    nextEvent: () => NotificationDto | null;
    recent: () => ChannelDto[];
    allCaughtUp: () => boolean;
    isFirstRun: () => boolean;
    totalUnread: () => number;
  };

  it('reports all caught up when nothing is waiting', () => {
    channelSvc.updateCache([channel('c1', 'general')]);
    fixture.detectChanges();
    expect(inner().allCaughtUp()).toBeTrue();
  });

  it('counts only unread mentions, not read ones or other kinds', () => {
    notifSvc.notifications.set([
      notif({ id: 'a', isRead: false }),
      notif({ id: 'b', isRead: true }),
      notif({ id: 'c', isRead: false, type: NotificationType.DirectMessage }),
    ]);
    fixture.detectChanges();
    expect(inner().mentions().map(n => n.id)).toEqual(['a']);
    expect(inner().allCaughtUp()).toBeFalse();
  });

  it('orders unread channels by how much is waiting in them', () => {
    channelSvc.updateCache([channel('c1', 'quiet'), channel('c2', 'busy'), channel('c3', 'read')]);
    fixture.componentRef.setInput('unreadMap', { c1: 2, c2: 9 });
    fixture.detectChanges();
    expect(inner().unreadChannels().map(c => c.name)).toEqual(['busy', 'quiet']);
  });

  it('picks the soonest future event and ignores ones already past', () => {
    const past   = new Date(Date.now() - 3_600_000).toISOString();
    const soon   = new Date(Date.now() + 3_600_000).toISOString();
    const later  = new Date(Date.now() + 7_200_000).toISOString();
    notifSvc.notifications.set([
      notif({ id: 'later', type: NotificationType.EventReminder, occursAtUtc: later }),
      notif({ id: 'past',  type: NotificationType.EventReminder, occursAtUtc: past }),
      notif({ id: 'soon',  type: NotificationType.EventReminder, occursAtUtc: soon }),
    ]);
    fixture.detectChanges();
    expect(inner().nextEvent()?.id).toBe('soon');
  });

  it('shows the first-run checklist only when there are no channels at all', () => {
    channelSvc.updateCache([]);
    fixture.detectChanges();
    expect(inner().isFirstRun()).toBeTrue();

    channelSvc.updateCache([channel('c1', 'general')]);
    fixture.detectChanges();
    expect(inner().isFirstRun()).toBeFalse();
  });

  it('lists recently visited channels newest first, skipping ones no longer in the cache', () => {
    channelSvc.updateCache([channel('c1', 'general'), channel('c2', 'random')]);
    channelSvc.selectChannel('c1');
    channelSvc.selectChannel('c2');
    fixture.detectChanges();
    // c2 was opened last, and a stale id would simply not resolve.
    expect(inner().recent().map(c => c.name)).toEqual(['random', 'general']);
  });

  it('sums unread across channels for the summary line', () => {
    fixture.componentRef.setInput('unreadMap', { c1: 2, c2: 3 });
    fixture.detectChanges();
    expect(inner().totalUnread()).toBe(5);
  });

  it('emits the channel id when a mention card is opened', () => {
    const opened: string[] = [];
    component.openChannel.subscribe(id => opened.push(id));
    (component as unknown as { openMention(n: NotificationDto): void })
      .openMention(notif({ channelId: 'c9' }));
    expect(opened).toEqual(['c9']);
  });
});
