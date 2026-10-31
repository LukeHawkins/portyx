/** A reusable toggle row used in settings sections. */
export function ToggleRow({
  label,
  checked,
  onToggle,
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={checked}
      className="flex w-full items-center justify-between rounded-lg px-1 py-1 text-sm transition-colors hover:bg-foreground/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
    >
      <span className="text-foreground/80">{label}</span>
      <span
        aria-hidden
        className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
          checked ? "bg-accent/80" : "bg-foreground/20"
        }`}
      >
        <span
          style={{ left: checked ? "18px" : "2px", transition: "left 150ms ease" }}
          className="absolute top-[2px] size-4 rounded-full bg-white shadow"
        />
      </span>
    </button>
  );
}
