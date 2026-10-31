import { primaryBtnCls } from "@web/components/ui/settings-primitives";

/**
 * The one rule for every Save button in Settings: clickable only when the edited value differs
 * from the saved value, the value is valid, and no save is in flight. Submit handlers call this
 * too, so Enter in a field follows the same rule as the button.
 */
export function canSave({
  dirty,
  valid = true,
  pending = false,
}: {
  dirty: boolean;
  valid?: boolean;
  pending?: boolean;
}): boolean {
  return dirty && valid && !pending;
}

/** Submit button for a settings form. Disabled (real `disabled` attribute) unless `canSave`. */
export function SaveButton({
  dirty,
  valid = true,
  pending = false,
}: {
  dirty: boolean;
  valid?: boolean;
  pending?: boolean;
}) {
  return (
    <button type="submit" disabled={!canSave({ dirty, valid, pending })} className={primaryBtnCls}>
      {pending ? "Saving…" : "Save"}
    </button>
  );
}
