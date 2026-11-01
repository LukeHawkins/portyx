import type { ReactNode } from "react";

/** Focus ring shared by settings buttons. */
export const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** Input field styled consistently with the rest of the dashboard. */
export const inputCls =
  "w-full rounded-lg border border-border bg-foreground/[0.04] px-2.5 py-1.5 text-foreground text-sm placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** The accent button class for the primary action of a settings section. */
export const primaryBtnCls =
  "rounded-lg bg-accent/90 px-3 py-1.5 font-medium text-accent-foreground text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-accent/90 aria-disabled:cursor-wait aria-disabled:opacity-40";

/** Small section header, matches the tile TileHeader label style. */
export function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <p className="mb-3 font-medium text-[0.6rem] uppercase tracking-[0.18em] text-muted-foreground/80">
      {children}
    </p>
  );
}
