import { type RefObject, useEffect, useRef } from "react";

interface PickerEscapeOptions {
  /** True while the picker is open (it closes when focus leaves `containerRef`). */
  open: boolean;
  /** True while its list is actually drawn: Escape is only taken while this is true. */
  listVisible: boolean;
  close: () => void;
  /** Focused again after Escape closes the picker. */
  returnFocusRef: RefObject<HTMLElement | null>;
  /** The picker wrapper: tabbing out of it closes the picker. */
  containerRef: RefObject<HTMLElement | null>;
}

/**
 * While a picker (select, combobox, app picker, icon picker) shows its list, Escape closes only
 * that picker: one Escape closes one picker, it never reaches the form dialog around it, and
 * focus returns to `returnFocusRef`. It listens on the document in the capture phase, because a
 * mouse click may leave the keyboard focus outside the picker (Safari does not focus a button on
 * click). Focus moving to another element outside the picker closes it too. Focus moving to an
 * element that holds the picker (Safari focuses the form dialog on a click in it) does not.
 */
export function usePickerEscape({
  open,
  listVisible,
  close,
  returnFocusRef,
  containerRef,
}: PickerEscapeOptions) {
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    if (!listVisible) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      closeRef.current();
      returnFocusRef.current?.focus();
    }
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [listVisible, returnFocusRef]);

  useEffect(() => {
    const container = containerRef.current;
    if (!open || !container) return;
    function onFocusOut(event: FocusEvent) {
      const next = event.relatedTarget;
      // A null target is a click on blank space or the window losing focus: stay open.
      // Safari (WebKit) moves focus to the open <dialog> on a mouse down on a button inside it,
      // so focus on an element that holds the picker is a click in the picker: stay open, or the
      // list unmounts before the click lands and the pick is lost.
      if (next instanceof Node && !container?.contains(next) && !next.contains(container)) {
        closeRef.current();
      }
    }
    container.addEventListener("focusout", onFocusOut);
    return () => container.removeEventListener("focusout", onFocusOut);
  }, [open, containerRef]);
}
