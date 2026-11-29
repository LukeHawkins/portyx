import { LOOK_IDS, type LookId } from "@shared";
import { focusRing } from "@web/components/ui/settings-primitives";
import { Check } from "lucide-react";
import type { ReactNode } from "react";

/** What the user reads for each look. */
export const LOOK_COPY: Record<LookId, { label: string; line: string }> = {
  calm: { label: "Calm", line: "Only the clock." },
  balanced: { label: "Balanced", line: "To do, weather, shortcuts." },
  full: { label: "Full", line: "Every tile." },
};

/** A block in a schematic: a tile drawn as a rounded rectangle. */
function Block({ className = "", children }: { className?: string; children?: ReactNode }) {
  return (
    <div className={`rounded-[3px] border border-foreground/25 bg-foreground/[0.16] ${className}`}>
      {children}
    </div>
  );
}

/**
 * A small drawing of a look, made of CSS boxes (no image, so the bundle stays small). It follows
 * the real layouts: Calm is a clock on the background, Balanced is three columns, Full is every tile.
 */
export function LookSchematic({ look }: { look: LookId }) {
  return (
    <div
      aria-hidden
      className="relative aspect-[8/5] w-full overflow-hidden rounded-md border border-foreground/10 bg-gradient-to-br from-foreground/[0.03] via-foreground/[0.07] to-foreground/[0.14]"
    >
      {look === "calm" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
          <div className="h-[2px] w-[22%] rounded-full bg-foreground/35" />
          <div className="h-[22%] w-[42%] rounded-[3px] bg-foreground/65" />
          <div className="h-[2px] w-[28%] rounded-full bg-foreground/30" />
        </div>
      )}
      {look === "balanced" && (
        <div className="absolute inset-1.5 grid grid-cols-[1fr_1.6fr_1fr] gap-1">
          <Block />
          <div className="grid min-h-0 grid-rows-[1fr_auto] gap-1">
            <Block className="grid place-items-center">
              <div className="h-[30%] w-[52%] rounded-[2px] bg-foreground/55" />
            </Block>
            <Block className="h-3" />
          </div>
          <Block />
        </div>
      )}
      {look === "full" && (
        <div className="absolute inset-1.5 grid grid-cols-[1fr_1.6fr_1fr] gap-1">
          <div className="grid min-h-0 grid-rows-2 gap-1">
            <Block />
            <Block />
          </div>
          <div className="grid min-h-0 grid-rows-[auto_1fr_auto] gap-1">
            <Block className="h-2" />
            <Block className="grid place-items-center">
              <div className="h-[34%] w-[52%] rounded-[2px] bg-foreground/55" />
            </Block>
            <div className="grid h-3 grid-cols-2 gap-1">
              <Block />
              <Block />
            </div>
          </div>
          <Block />
        </div>
      )}
    </div>
  );
}

/**
 * The three looks as a row of choices (the welcome card and Settings > Layout share it). `value`
 * is the look the tiles match, or "custom": then none is pressed and a line says so.
 */
export function LookPicker({
  value,
  onChange,
}: {
  value: LookId | "custom";
  onChange: (look: LookId) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <fieldset className="m-0 grid min-w-0 grid-cols-3 gap-2 border-0 p-0">
        <legend className="sr-only">Look</legend>
        {LOOK_IDS.map((id) => {
          const selected = value === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={selected}
              aria-label={`${LOOK_COPY[id].label}: ${LOOK_COPY[id].line}`}
              onClick={() => !selected && onChange(id)}
              className={`flex flex-col gap-2 rounded-xl border p-2 text-left transition-[border-color,background-color,box-shadow] ${focusRing} ${
                selected
                  ? "border-foreground/60 bg-foreground/[0.06] ring-2 ring-foreground/20"
                  : "border-border hover:border-foreground/35 hover:bg-foreground/[0.03]"
              }`}
            >
              <LookSchematic look={id} />
              <span className="flex flex-col gap-0.5 px-0.5 pb-0.5">
                <span className="flex items-center gap-1 font-medium text-foreground text-xs">
                  {LOOK_COPY[id].label}
                  {selected && <Check className="size-3" aria-hidden />}
                </span>
                <span className="text-[0.65rem] text-muted-foreground leading-snug">
                  {LOOK_COPY[id].line}
                </span>
              </span>
            </button>
          );
        })}
      </fieldset>
      {value === "custom" && (
        <p role="status" className="text-[0.65rem] text-muted-foreground/70">
          Custom: your own mix of tiles.
        </p>
      )}
    </div>
  );
}
