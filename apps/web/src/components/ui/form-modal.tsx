import { X } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

interface FormModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Max width class — defaults to "max-w-sm". Pass "max-w-md" for wider forms (icon picker). */
  maxWidth?: string;
}

/**
 * Fixed glass modal overlay for add/edit forms. Same pattern as SettingsDialog:
 * dark backdrop, glass panel with tile-enter animation, Escape + backdrop-click
 * to dismiss. Rendered as a sibling of the tile's GlassCard so it escapes the
 * backdrop-filter stacking context.
 */
export function FormModal({ title, onClose, children, maxWidth = "max-w-sm" }: FormModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: modal backdrop — Escape also closes
    <div
      className={`fixed inset-0 z-30 flex items-start justify-center overflow-y-auto p-4 pt-[10vh]`}
      style={{ background: "oklch(0.05 0.01 265 / 0.7)" }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onClose()}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`glass relative flex w-full ${maxWidth} flex-col rounded-2xl outline-none`}
        style={{ animation: "tile-enter 200ms cubic-bezier(0.16,1,0.3,1) both" }}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3.5">
          <h2 className="font-medium text-sm tracking-wide text-foreground">{title}</h2>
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
    </div>
  );
}
