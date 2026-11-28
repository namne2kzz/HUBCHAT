import { stripBakedUtc } from './reminder-preview.util';

/**
 * Legacy reminder rows carry the time inside their preview text. Left alone they show the time
 * twice — once in UTC, which every reader outside UTC has to convert in their head.
 */
describe('stripBakedUtc', () => {
  it('removes a trailing "starts at … UTC"', () => {
    expect(stripBakedUtc('Standup - BUG-005 verification starts at 2026-11-22 05:50 UTC'))
      .toBe('Standup - BUG-005 verification');
  });

  it('handles the ISO "T" separator and a Z suffix', () => {
    expect(stripBakedUtc('Release sign-off starts at 2026-11-21T15:53Z'))
      .toBe('Release sign-off');
  });

  it('handles seconds in the timestamp', () => {
    expect(stripBakedUtc('Review starts at 2026-11-21 15:53:04 UTC')).toBe('Review');
  });

  it('leaves a preview with no baked time untouched', () => {
    expect(stripBakedUtc('Sprint review')).toBe('Sprint review');
  });

  it('does not eat a time in the MIDDLE of the text', () => {
    // Only a trailing stamp is the baked one; a title may legitimately mention a time.
    const t = 'Deploy at 2026-11-21 15:53 UTC then verify';
    expect(stripBakedUtc(t)).toBe(t);
  });

  it('trims the separator left behind', () => {
    expect(stripBakedUtc('Standup · starts at 2026-11-22 05:50 UTC')).toBe('Standup');
  });
});
