/**
 * A new group DM is stored under a deterministic placeholder the server derives from its member
 * ids ("gdm-" + 32 hex characters). That string is an identity, not a label, so the UI builds a
 * name from the members instead — until someone renames the group, after which their name wins.
 */
const GENERATED_GROUP_NAME = /^gdm-[0-9a-f]{32}$/i;

/**
 * Whether a group DM still carries the server's placeholder name.
 * @param name The channel's stored name.
 * @returns True when nobody has named this group yet.
 */
export function isGeneratedGroupName(name: string | null | undefined): boolean {
  return !name || GENERATED_GROUP_NAME.test(name);
}
