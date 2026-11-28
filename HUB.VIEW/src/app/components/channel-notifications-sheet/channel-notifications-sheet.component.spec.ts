import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ChannelNotificationsSheetComponent } from './channel-notifications-sheet.component';
import { ChannelNotificationLevel } from '../../models/channel.model';
import { ConfigService } from '../../core/services/config.service';

/**
 * This sheet decides whether a channel can reach someone. Sending the wrong level — or closing as
 * though it saved when the request failed — silences a channel the user meant to keep hearing from.
 */
describe('ChannelNotificationsSheetComponent', () => {
  let fixture: ComponentFixture<ChannelNotificationsSheetComponent>;
  let component: ChannelNotificationsSheetComponent;
  let http: HttpTestingController;

  const API = 'http://localhost:5000/api/v1';
  const URL = `${API}/channels/c1/notifications`;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ChannelNotificationsSheetComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ConfigService, useValue: { apiBaseUrl: API, dashboardUrl: '', hubUrl: '' } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ChannelNotificationsSheetComponent);
    component = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    fixture.componentRef.setInput('channelId', 'c1');
    fixture.componentRef.setInput('channelName', 'dev-chat');
  });

  afterEach(() => http.verify());

  /** Reaches the protected state the template drives. */
  const inner = () => component as unknown as {
    picked: { (): ChannelNotificationLevel; set(v: ChannelNotificationLevel): void };
    pickedMuted: { (): boolean; set(v: boolean): void };
    saving: () => boolean;
    save(): void;
    toggleMute(): void;
  };

  const options = () =>
    Array.from(fixture.nativeElement.querySelectorAll('.cns-option')) as HTMLElement[];

  it('starts on the level the member already has', () => {
    fixture.componentRef.setInput('level', ChannelNotificationLevel.MentionsOnly);
    fixture.detectChanges();
    expect(inner().picked()).toBe(ChannelNotificationLevel.MentionsOnly);
  });

  it('marks exactly one option as checked', () => {
    fixture.componentRef.setInput('level', ChannelNotificationLevel.Nothing);
    fixture.detectChanges();
    const checked = options().filter(o => o.getAttribute('aria-checked') === 'true');
    expect(checked.length).toBe(1);
    expect(checked[0].textContent).toContain('Nothing');
  });

  it('PUTs the picked level and mute flag', () => {
    fixture.detectChanges();
    inner().picked.set(ChannelNotificationLevel.MentionsAndDms);
    inner().toggleMute();
    inner().save();

    const req = http.expectOne(URL);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({
      level: ChannelNotificationLevel.MentionsAndDms, muted: true, muteMinutes: null,
    });
    req.flush(null);
  });

  it('emits the saved values and closes on success', () => {
    fixture.detectChanges();
    const saved: { level: ChannelNotificationLevel; muted: boolean }[] = [];
    let closed = 0;
    component.saved.subscribe(v => saved.push(v));
    component.closed.subscribe(() => closed++);

    inner().picked.set(ChannelNotificationLevel.AllMessages);
    inner().save();
    http.expectOne(URL).flush(null);

    expect(saved).toEqual([{ level: ChannelNotificationLevel.AllMessages, muted: false }]);
    expect(closed).toBe(1);
  });

  it('stays open when the save fails, so the choice is not lost', () => {
    fixture.detectChanges();
    let closed = 0;
    component.closed.subscribe(() => closed++);

    inner().picked.set(ChannelNotificationLevel.Nothing);
    inner().save();
    http.expectOne(URL)
      .flush('nope', { status: 500, statusText: 'Server Error' });

    expect(closed).toBe(0);
    expect(inner().saving()).toBeFalse();   // and the button is usable again
    expect(inner().picked()).toBe(ChannelNotificationLevel.Nothing);
  });

  it('does not fire a second request while one is in flight', () => {
    fixture.detectChanges();
    inner().save();
    inner().save();
    http.expectOne(URL).flush(null);
  });
});
