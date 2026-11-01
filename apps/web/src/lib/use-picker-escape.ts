import { type RefObject, useEffect, useRef } from "react";

/**
 * While a picker (select, combobox, app picker, icon picker) is open, Escape closes only that
 * picker: it never reaches the form dialog around it, and focus returns to `returnFocusRef`.
 * It listens on the document in the capture phase, because a mouse click may leave the
 * keyboard focus outside the picker (Safari does not focus a button on click).
 */
export function usePickerEscape(
  open: boolean,
  close: () => void,
  returnFocusRef: RefObject<HTMLElement | null>,
) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      closeRef.current();
      returnFocusRef.current?.focus();
    }
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [open, returnFocusRef]);
}
