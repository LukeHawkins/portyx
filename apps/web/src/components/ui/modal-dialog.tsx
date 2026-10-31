import { type MouseEvent, type ReactNode, useEffect, useRef } from "react";

interface ModalDialogProps {
  /** The `id` of the element that holds the dialog title. Gives the dialog its accessible name. */
  titleId: string;
  onClose: () => void;
  children: ReactNode;
  /** Classes for the glass panel (width, padding, layout). The wrapper adds the glass look. */
  className?: string;
}

/**
 * The one modal shell. A native `<dialog>` opened with `showModal()`, so the browser traps focus,
 * makes the page behind inert, maps Escape to the `cancel` event and draws the dialog in the top
 * layer. Mount it to open it, unmount it to close it. A click on the backdrop closes it. Focus
 * returns to the element that was focused when the dialog opened.
 * The entrance animation and backdrop colour come from `.portyx-dialog` in index.css.
 */
export function ModalDialog({ titleId, onClose, children, className = "" }: ModalDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  function onBackdropClick(e: MouseEvent<HTMLDialogElement>) {
    // A click on the backdrop targets the dialog itself, outside its box. A click on the panel
    // padding also targets the dialog, so compare the point with the box.
    if (e.target !== e.currentTarget) return;
    const r = e.currentTarget.getBoundingClientRect();
    const outside =
      e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    if (outside) onClose();
  }

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the backdrop click is a pointer shortcut; Escape and the Close button are the keyboard routes
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={onBackdropClick}
      className={`portyx-dialog glass m-auto text-foreground outline-none ${className}`}
    >
      {children}
    </dialog>
  );
}
