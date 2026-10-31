import { X } from "lucide-react";
import { type ReactNode, useId } from "react";
import { ModalDialog } from "./modal-dialog";

interface FormModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Max width class — defaults to "max-w-sm". Pass "max-w-md" for wider forms (icon picker). */
  maxWidth?: string;
}

/**
 * Glass modal for add/edit forms, built on `ModalDialog` (native `<dialog>`: focus trap, inert
 * page, Escape, backdrop click, focus return).
 */
export function FormModal({ title, onClose, children, maxWidth = "max-w-sm" }: FormModalProps) {
  const titleId = useId();
  return (
    <ModalDialog
      titleId={titleId}
      onClose={onClose}
      className={`relative w-full ${maxWidth} rounded-2xl`}
    >
      <div className="flex flex-col">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3.5">
          <h2 id={titleId} className="font-medium text-sm tracking-wide text-foreground">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        {/* Body */}
        <div className="p-5">{children}</div>
      </div>
    </ModalDialog>
  );
}
