/** One choice in a {@link AppDropdownComponent}. The value is what the caller stores. */
export interface DropdownOption {
  /** Stored value; `null` is a legitimate choice ("No reminder", "Don't clear"). */
  value: number | null;
  /** What the row reads. */
  label: string;
}
