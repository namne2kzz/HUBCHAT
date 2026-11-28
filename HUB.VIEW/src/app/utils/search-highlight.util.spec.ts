import { highlightSegments, snippetAround } from './search-highlight.util';

/**
 * These run over every global search result the sidebar renders. A mistake here either hides the
 * match the user searched for, or drops characters out of the message body entirely — the segments
 * are concatenated back into what is shown, so losing one silently rewrites someone's message.
 */
describe('highlightSegments', () => {
  /** The segments must always reassemble into exactly the input. */
  const rebuilt = (body: string, term: string) =>
    highlightSegments(body, term).map(s => s.text).join('');

  it('marks the matched run and leaves the rest alone', () => {
    expect(highlightSegments('the release is ready', 'release')).toEqual([
      { text: 'the ', match: false },
      { text: 'release', match: true },
      { text: ' is ready', match: false },
    ]);
  });

  it('matches case-insensitively but keeps the original casing', () => {
    expect(highlightSegments('Release Notes', 'release')).toEqual([
      { text: 'Release', match: true },
      { text: ' Notes', match: false },
    ]);
  });

  it('marks every occurrence, not just the first', () => {
    const marked = highlightSegments('ship it, then ship again', 'ship').filter(s => s.match);
    expect(marked.length).toBe(2);
  });

  it('matches each word of a multi-word term independently', () => {
    const marked = highlightSegments('deploy the release', 'release deploy').filter(s => s.match);
    expect(marked.map(s => s.text)).toEqual(['deploy', 'release']);
  });

  it('merges overlapping matches instead of nesting them', () => {
    // "re" and "release" both hit at index 0; without merging this produced a zero-length run
    // and duplicated characters.
    const segs = highlightSegments('release', 'release re');
    expect(segs).toEqual([{ text: 'release', match: true }]);
    expect(rebuilt('release', 'release re')).toBe('release');
  });

  it('returns the body unchanged when nothing matches', () => {
    expect(highlightSegments('lunch?', 'release')).toEqual([{ text: 'lunch?', match: false }]);
  });

  it('returns the body unchanged for a blank term', () => {
    expect(highlightSegments('anything', '   ')).toEqual([{ text: 'anything', match: false }]);
  });

  it('handles an empty body', () => {
    expect(highlightSegments('', 'release')).toEqual([{ text: '', match: false }]);
  });

  it('never loses or duplicates characters', () => {
    const body = 'release the release notes for the release';
    expect(rebuilt(body, 'release')).toBe(body);
    expect(rebuilt(body, 'release notes')).toBe(body);
    expect(rebuilt(body, 'nothing')).toBe(body);
  });

  it('treats regex metacharacters in the term as literal text', () => {
    // indexOf, not RegExp — so "100%" or "a.b" cannot blow up or match wildly.
    expect(highlightSegments('100% done', '100%')).toEqual([
      { text: '100%', match: true },
      { text: ' done', match: false },
    ]);
    expect(highlightSegments('a.b', '.')).toEqual([
      { text: 'a', match: false },
      { text: '.', match: true },
      { text: 'b', match: false },
    ]);
  });
});

describe('snippetAround', () => {
  const long = 'x'.repeat(200);

  it('returns a short body unchanged', () => {
    expect(snippetAround('short message', 'short')).toBe('short message');
  });

  it('trims a long body and marks the cut', () => {
    const out = snippetAround(long, 'nothing');
    expect(out.length).toBeLessThan(long.length);
    expect(out.endsWith('…')).toBeTrue();
  });

  it('centres the snippet on the first match rather than always starting at the beginning', () => {
    const body = 'a'.repeat(150) + 'NEEDLE' + 'b'.repeat(150);
    const out = snippetAround(body, 'needle');
    expect(out).toContain('NEEDLE');
    expect(out.startsWith('…')).toBeTrue();
  });

  it('keeps the opening when the match is already near the start', () => {
    const body = 'NEEDLE' + 'b'.repeat(200);
    expect(snippetAround(body, 'needle').startsWith('NEEDLE')).toBeTrue();
  });
});
