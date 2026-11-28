import { TestBed } from '@angular/core/testing';
import { ConfigService } from '../../core/services/config.service';
import { ChannelDetailPageComponent } from './channel-detail-page.component';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { ActivatedRoute } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { MessageDto } from '../../models/message.model';

/** A server-shaped message, for stubbing MessageService.send. */
const SERVER_MSG: MessageDto = {
  id: 'server-1', channelId: 'test-id', parentId: null, replyToId: null, forwardedFromId: null,
  authorId: 'me', body: 'hi', format: 1, mentions: [], reactions: [], attachments: [],
  editedAt: null, createdAt: new Date().toISOString(),
};

describe('ChannelDetailPageComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ChannelDetailPageComponent],
      providers: [
        // PresenceService reads apiBaseUrl at construction; without a stub the real
        // ConfigService has no loaded config and the component dies before any assertion.
        { provide: ConfigService, useValue: { apiBaseUrl: '', hubUrl: '', dashboardUrl: '' } },
        provideHttpClient(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'test-id' } } } },
      ],
    }).compileComponents();
  });

  it('should create', () => {
    const f = TestBed.createComponent(ChannelDetailPageComponent);
    expect(f.componentInstance).toBeTruthy();
  });

  describe('pinned bar sync (applyPinToBar)', () => {
    interface PinInternals {
      pinnedMessages: { (): { id: string }[]; set(v: unknown[]): void };
      messages: { set(v: unknown[]): void };
      applyPinToBar(id: string, pin: boolean): void;
    }
    const make = () => {
      const f = TestBed.createComponent(ChannelDetailPageComponent);
      return f.componentInstance as unknown as PinInternals;
    };

    it('removes a message from the bar on unpin', () => {
      const c = make();
      c.pinnedMessages.set([{ id: 'a' }, { id: 'b' }]);
      c.applyPinToBar('a', false);
      expect(c.pinnedMessages().map(m => m.id)).toEqual(['b']);
    });

    it('prepends a newly pinned message (newest first) from the loaded messages', () => {
      const c = make();
      c.messages.set([{ id: 'x', authorId: 'u', body: 'hi' }]);
      c.pinnedMessages.set([{ id: 'b' }]);
      c.applyPinToBar('x', true);
      expect(c.pinnedMessages().map(m => m.id)).toEqual(['x', 'b']);
    });

    it('does not double-add an already-pinned message', () => {
      const c = make();
      c.messages.set([{ id: 'x', authorId: 'u', body: 'hi' }]);
      c.pinnedMessages.set([{ id: 'x' }]);
      c.applyPinToBar('x', true);
      expect(c.pinnedMessages().map(m => m.id)).toEqual(['x']);
    });
  });

  describe('targetLabel (forward list)', () => {
    // ChannelType: Public=0, Private=1, Dm=2, GroupDm=3 (mirrors channel.model).
    const label = (ch: unknown) => {
      const f = TestBed.createComponent(ChannelDetailPageComponent);
      return (f.componentInstance as unknown as { targetLabel(c: unknown): string }).targetLabel(ch);
    };

    it('prefixes a channel with #', () => {
      expect(label({ type: 0, name: 'general', otherUserId: null })).toBe('#general');
    });

    it('shows the partner name for a DM, never the dm-… slug', () => {
      const f = TestBed.createComponent(ChannelDetailPageComponent);
      const c = f.componentInstance as unknown as {
        authors: { set(v: Record<string, { id: string; name: string }>): void };
        targetLabel(ch: unknown): string;
      };
      c.authors.set({ u2: { id: 'u2', name: 'Dev User' } });
      expect(c.targetLabel({ type: 2, name: 'dm-000-000', otherUserId: 'u2' })).toBe('Dev User');
    });

    it('falls back to "Direct message" when the partner is unknown', () => {
      expect(label({ type: 2, name: 'dm-000-000', otherUserId: 'u9' })).toBe('Direct message');
    });
  });

  /**
   * Optimistic send. Before this, a message appeared only once the server answered and a failed send
   * vanished without a word — the user's text was simply gone. The row must appear at once, be
   * replaced by the server's copy on success, and survive as retryable on failure.
   */
  describe('optimistic send', () => {
    interface SendInternals {
      messages: { (): { id: string; sendState?: string }[]; set(v: unknown[]): void };
      postMessage(req: unknown): void;
      retrySend(id: string): void;
      discardSend(id: string): void;
      channelId: string;
    }

    /** Builds the component with MessageService.send stubbed to the given outcome. */
    const make = (send: jasmine.Spy) => {
      const f = TestBed.createComponent(ChannelDetailPageComponent);
      const c = f.componentInstance as unknown as SendInternals;
      (c as unknown as { messageSvc: { send: jasmine.Spy } }).messageSvc.send = send;
      c.channelId = 'test-id';
      c.messages.set([]);
      return c;
    };

    const req = { body: 'hi', format: 1 };

    it('shows the message as sending before the server answers', () => {
      // never emits — the request is still in flight
      const c = make(jasmine.createSpy('send').and.returnValue(new Subject()));
      c.postMessage(req);
      expect(c.messages().length).toBe(1);
      expect(c.messages()[0].sendState).toBe('sending');
    });

    it('replaces the pending row with the server copy, leaving no duplicate', () => {
      const server = { ...SERVER_MSG, id: 'server-1' };
      const c = make(jasmine.createSpy('send').and.returnValue(of(server)));
      c.postMessage(req);
      expect(c.messages().map(m => m.id)).toEqual(['server-1']);
      expect(c.messages()[0].sendState).toBeUndefined();
    });

    it('keeps the message as failed when the send errors', () => {
      const c = make(jasmine.createSpy('send').and.returnValue(throwError(() => new Error('offline'))));
      c.postMessage(req);
      expect(c.messages().length).toBe(1);
      expect(c.messages()[0].sendState).toBe('failed');
    });

    it('reuses the original idempotency key on retry, so a committed send is not duplicated', () => {
      const send = jasmine.createSpy('send').and.returnValue(throwError(() => new Error('offline')));
      const c = make(send);
      c.postMessage(req);
      const firstKey = send.calls.mostRecent().args[1].clientMessageId;
      const pendingId = c.messages()[0].id;

      c.retrySend(pendingId);
      expect(send.calls.mostRecent().args[1].clientMessageId).toBe(firstKey);
      // Still one row, not two.
      expect(c.messages().length).toBe(1);
    });

    it('drops the message on discard and does not resend it', () => {
      const send = jasmine.createSpy('send').and.returnValue(throwError(() => new Error('offline')));
      const c = make(send);
      c.postMessage(req);
      send.calls.reset();

      c.discardSend(c.messages()[0].id);
      expect(c.messages()).toEqual([]);
      expect(send).not.toHaveBeenCalled();
    });
  });
});
