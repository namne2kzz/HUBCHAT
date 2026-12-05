import { isGeneratedGroupName } from './group-name.util';

describe('isGeneratedGroupName', () => {
  it('recognises the server placeholder', () => {
    expect(isGeneratedGroupName('gdm-0123456789abcdef0123456789abcdef')).toBeTrue();
  });

  it('treats a name somebody chose as their own', () => {
    expect(isGeneratedGroupName('Release crew')).toBeFalse();
  });

  it('does not mistake a chosen name that merely starts with gdm-', () => {
    // The hash is exactly 32 hex characters; anything else is a person's wording.
    expect(isGeneratedGroupName('gdm-team')).toBeFalse();
    expect(isGeneratedGroupName('gdm-0123')).toBeFalse();
  });

  it('counts a missing name as not yet named', () => {
    expect(isGeneratedGroupName('')).toBeTrue();
    expect(isGeneratedGroupName(null)).toBeTrue();
  });
});
