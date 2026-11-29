import { type RefObject, useEffect } from "react";

/** How long the search bar and the controls stay after the last pointer move in the Calm look. */
export const CALM_IDLE_MS = 3000;

/**
 * Calm look only: shows the search bar and the controls strip while the user is active.
 * It sets `data-awake` on `root` when the pointer moves or presses, or when focus moves, and
 * removes it `CALM_IDLE_MS` after the last of those. The CSS does the fade. Keyboard focus inside
 * the search bar or the strip keeps them visible by itself (`:focus-within`).
 *
 * Cost: one passive pointer listener that only writes a number, and one timer that runs while
 * awake. Both are removed when `active` is false or the page unmounts.
 */
export function useCalmWake(root: RefObject<HTMLElement | null>, active: boolean): void {
  useEffect(() => {
    const el = root.current;
    if (!active || !el) return;
    let awake = false;
    let last = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const sleep = () => {
      awake = false;
      timer = undefined;
      el.removeAttribute("data-awake");
    };
    const check = () => {
      const left = CALM_IDLE_MS - (performance.now() - last);
      if (left > 0) timer = setTimeout(check, left);
      else sleep();
    };
    const wake = () => {
      last = performance.now();
      if (awake) return;
      awake = true;
      el.setAttribute("data-awake", "");
      timer = setTimeout(check, CALM_IDLE_MS);
    };

    window.addEventListener("pointermove", wake, { passive: true });
    window.addEventListener("pointerdown", wake, { passive: true });
    document.addEventListener("focusin", wake);
    document.addEventListener("focusout", wake);
    return () => {
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("pointerdown", wake);
      document.removeEventListener("focusin", wake);
      document.removeEventListener("focusout", wake);
      if (timer !== undefined) clearTimeout(timer);
      el.removeAttribute("data-awake");
    };
  }, [root, active]);
}
