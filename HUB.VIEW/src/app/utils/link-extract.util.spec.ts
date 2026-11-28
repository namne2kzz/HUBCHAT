import { extractSharedLinks } from './link-extract.util';
import { MessageDto } from '../models/message.model';

/**
 * The Links tab is built entirely from message text, so the parsing is the feature. A trailing
 * bracket left on a URL produces a dead link, and a missed duplicate fills the tab with one URL.
 */
describe('extractSharedLinks', () => {
  const msg = (body: string, over: Partial<MessageDto> = {}): MessageDto => ({
    id: 'm1', channelId: 'c1', parentId: null, replyToId: null, forwardedFromId: null,
    authorId: 'u1', body, format: 1, mentions: [], reactions: [], attachments: [],
    editedAt: null, createdAt: '2026-11-01T10:00:00Z', ...over,
  } as MessageDto);

  it('returns nothing for a message with no links', () => {
    expect(extractSharedLinks([msg('just chatting')])).toEqual([]);
  });

  it('pulls out the url and its host without www.', () => {
    const [link] = extractSharedLinks([msg('see https://www.github.com/nexus/hub/pull/218')]);
    expect(link.url).toBe('https://www.github.com/nexus/hub/pull/218');
    expect(link.host).toBe('github.com');
  });

  it('trims sentence punctuation that is not part of the url', () => {
    const [link] = extractSharedLinks([msg('it is at https://example.com/docs.')]);
    expect(link.url).toBe('https://example.com/docs');
  });

  it('finds several links in one message', () => {
    const links = extractSharedLinks([msg('https://a.com and https://b.com')]);
    expect(links.map(l => l.host)).toEqual(['a.com', 'b.com']);
  });

  it('keeps only the newest copy of a repeated url', () => {
    const links = extractSharedLinks([
      msg('https://a.com', { id: 'old', createdAt: '2026-11-01T10:00:00Z' }),
      msg('https://a.com', { id: 'new', createdAt: '2026-11-02T10:00:00Z' }),
    ]);
    expect(links.length).toBe(1);
    expect(links[0].messageId).toBe('new');
  });

  it('orders links newest first', () => {
    const links = extractSharedLinks([
      msg('https://older.com', { id: '1', createdAt: '2026-11-01T10:00:00Z' }),
      msg('https://newer.com', { id: '2', createdAt: '2026-11-03T10:00:00Z' }),
    ]);
    expect(links.map(l => l.host)).toEqual(['newer.com', 'older.com']);
  });

  it('skips deleted messages, so a removed link does not linger in the tab', () => {
    expect(extractSharedLinks([msg('https://a.com', { isDeleted: true })])).toEqual([]);
  });

  it('ignores text that only looks like a url', () => {
    expect(extractSharedLinks([msg('ftp://files.local/x and not-a-url.com')])).toEqual([]);
  });
});
