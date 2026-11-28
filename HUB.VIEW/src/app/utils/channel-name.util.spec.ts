import { isValidChannelName, normalizeChannelName } from './channel-name.util';

/**
 * This runs on every keystroke in the create-channel field, so a mistake here is visible as the
 * user types — a name that jumps around, or one that cannot be created despite looking fine.
 */
describe('normalizeChannelName', () => {
  it('lowercases', () => {
    expect(normalizeChannelName('Release')).toBe('release');
  });

  it('turns spaces into single hyphens', () => {
    expect(normalizeChannelName('release v1')).toBe('release-v1');
  });

  it('collapses runs of separators instead of stacking hyphens', () => {
    expect(normalizeChannelName('release   --  v1')).toBe('release-v1');
  });

  it('strips Vietnamese diacritics, including đ', () => {
    expect(normalizeChannelName('Thiết kế đẹp')).toBe('thiet-ke-dep');
  });

  it('drops punctuation rather than leaving it in the name', () => {
    expect(normalizeChannelName('q4: security review!')).toBe('q4-security-review');
  });

  it('trims a trailing hyphen when the name is finished', () => {
    expect(normalizeChannelName('release ')).toBe('release');
  });

  it('never leaves a leading hyphen, finished or not', () => {
    expect(normalizeChannelName(' release')).toBe('release');
    expect(normalizeChannelName(' release', false)).toBe('release');
  });

  it('KEEPS a trailing hyphen while typing, so the next word is not merged', () => {
    // Regression (BUG-007): trimming here made "Thiết kế V1" typed character by character
    // collapse to "thietkev1" — the separator was destroyed before the next letter arrived.
    expect(normalizeChannelName('Thiết ', false)).toBe('thiet-');
  });

  it('builds the right name when typed one character at a time', () => {
    const typed = 'Thiết kế V1';
    let shown = '';
    for (let i = 1; i <= typed.length; i++) {
      // Mirrors the component: normalise what is in the field after each keystroke.
      shown = normalizeChannelName(typed.slice(0, i), false);
    }
    expect(normalizeChannelName(shown)).toBe('thiet-ke-v1');
  });

  it('keeps digits and existing hyphens', () => {
    expect(normalizeChannelName('sprint-42')).toBe('sprint-42');
  });

  it('returns empty for input with nothing usable in it', () => {
    expect(normalizeChannelName('!!!')).toBe('');
    expect(normalizeChannelName('   ')).toBe('');
  });

  it('is stable: normalising twice changes nothing', () => {
    const once = normalizeChannelName('Thiết kế  v1!');
    expect(normalizeChannelName(once)).toBe(once);
  });

  it('pasting the whole string gives the same result as typing it', () => {
    expect(normalizeChannelName('Thiết kế V1')).toBe('thiet-ke-v1');
  });
});

describe('isValidChannelName', () => {
  it('rejects a name that is too short to mean anything', () => {
    expect(isValidChannelName('')).toBeFalse();
    expect(isValidChannelName('a')).toBeFalse();
  });

  it('accepts a normal name', () => {
    expect(isValidChannelName('release-v1')).toBeTrue();
  });

  it('rejects a name past the server limit', () => {
    expect(isValidChannelName('a'.repeat(101))).toBeFalse();
  });
});
