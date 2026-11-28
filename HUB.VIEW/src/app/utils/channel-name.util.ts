/**
 * Normalises what someone types into a valid channel name, as they type (screen spec page 5, note 1):
 * lower case, no diacritics, spaces and punctuation collapsed to single hyphens.
 *
 * Applied on every keystroke rather than on submit, so the name in the box is always the name that
 * will be created — no silent rewrite after pressing Create.
 *
 * @param input Raw text from the name field.
 * @param trimTrailing Whether to strip a trailing hyphen. False while typing: the user pressing
 *   space after "thiet" produces "thiet-", and stripping it there would swallow the separator
 *   before the next letter arrives, turning "Thiết kế V1" into "thietkev1". True on blur/submit.
 * @returns The normalised channel name; '' when nothing usable was typed.
 */
export function normalizeChannelName(input: string, trimTrailing = true): string {
  const core = input
    .toLowerCase()
    // Split accented characters into base + mark, then drop the marks: "Thiết kế" → "thiet ke".
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    // Vietnamese đ/Đ has no combining form, so NFD leaves it as-is.
    .replace(/đ/g, 'd')
    // Anything that is not a letter, digit or hyphen becomes a hyphen.
    .replace(/[^a-z0-9-]+/g, '-')
    // Collapse runs, and drop a leading hyphen, which is never valid at any point.
    .replace(/-{2,}/g, '-')
    .replace(/^-+/, '');

  return trimTrailing ? core.replace(/-+$/, '') : core;
}

/**
 * Whether a normalised name can be created.
 * @param name A name already passed through {@link normalizeChannelName}.
 * @returns True when it is long enough to be a channel name.
 */
export function isValidChannelName(name: string): boolean {
  return name.length >= 2 && name.length <= 100;
}
