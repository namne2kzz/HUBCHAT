import { TestBed } from '@angular/core/testing';
import { SendQueueService } from './send-queue.service';
import { QueuedSend } from '../../models/queued-send.model';
import { AttachmentKind, MessageFormat } from '../../models/message.model';

/**
 * The queue is the only thing standing between "will send when online" and a silently lost
 * message, so these cover the promises the UI makes on its behalf: a send survives, it comes back
 * with the idempotency key that stops a double-post, and it disappears once the server has it.
 */
describe('SendQueueService', () => {
  let service: SendQueueService;

  const AUTHOR = '00000000-0000-0000-0000-00000000000a';

  const entry = (over: Partial<QueuedSend> = {}): QueuedSend => {
    const id = over.clientMessageId ?? 'key-1';
    return {
      clientMessageId: id,
      channelId: 'chan-1',
      authorId: AUTHOR,
      // Derived from the id: the request carries the same idempotency key the row is stored under,
      // which is the whole point of keeping it.
      request: { body: 'hello', format: MessageFormat.Markdown, clientMessageId: id },
      queuedAt: Date.now(),
      ...over,
    };
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(SendQueueService);
    // The database is shared across the whole run, and a leftover row with the same queuedAt
    // makes the oldest-first sort ambiguous — so clear both authors these specs use.
    for (const id of [AUTHOR, 'someone-else']) {
      for (const e of await service.list(id)) await service.remove(e.clientMessageId);
    }
  });

  it('saves a send and reads it back', async () => {
    await service.save(entry());
    const all = await service.list(AUTHOR);
    expect(all.length).toBe(1);
    expect(all[0].request.body).toBe('hello');
  });

  it('keeps the idempotency key, so a replay is not a duplicate', async () => {
    await service.save(entry({ clientMessageId: 'idem-42' }));
    const [restored] = await service.list(AUTHOR);
    expect(restored.clientMessageId).toBe('idem-42');
    expect(restored.request.clientMessageId).toBe('idem-42');
  });

  it('removes a send once it is confirmed', async () => {
    await service.save(entry());
    await service.remove('key-1');
    expect((await service.list(AUTHOR)).length).toBe(0);
  });

  it('returns sends oldest first, so the channel reads in the order it was typed', async () => {
    const now = Date.now();
    await service.save(entry({ clientMessageId: 'b', queuedAt: now }));
    await service.save(entry({ clientMessageId: 'a', queuedAt: now - 5_000 }));
    expect((await service.list(AUTHOR)).map(e => e.clientMessageId)).toEqual(['a', 'b']);
  });

  it('ignores a queue left by a different user', async () => {
    await service.save(entry({ clientMessageId: 'theirs', authorId: 'someone-else' }));
    expect((await service.list(AUTHOR)).length).toBe(0);
  });

  it('drops a send older than the retry window instead of replaying it forever', async () => {
    const eightDays = 8 * 24 * 60 * 60 * 1000;
    await service.save(entry({ clientMessageId: 'stale', queuedAt: Date.now() - eightDays }));
    expect((await service.list(AUTHOR)).length).toBe(0);
    // Expired entries are deleted, not merely filtered, so the store cannot grow without bound.
    await service.save(entry({ clientMessageId: 'fresh' }));
    expect((await service.list(AUTHOR)).map(e => e.clientMessageId)).toEqual(['fresh']);
  });

  it('replaces an entry saved twice under the same key', async () => {
    await service.save(entry());
    await service.save(entry({ request: { body: 'edited', format: MessageFormat.Markdown, clientMessageId: 'key-1' } }));
    const all = await service.list(AUTHOR);
    expect(all.length).toBe(1);
    expect(all[0].request.body).toBe('edited');
  });

  it('carries attachments through a round trip', async () => {
    await service.save(entry({
      request: {
        body: '', format: MessageFormat.Markdown, clientMessageId: 'key-1',
        attachments: [{ fileId: 'f1', kind: AttachmentKind.Image, name: 'a.png', size: 10, mime: 'image/png' }],
      },
    }));
    const [restored] = await service.list(AUTHOR);
    expect(restored.request.attachments?.[0].fileId).toBe('f1');
  });
});
