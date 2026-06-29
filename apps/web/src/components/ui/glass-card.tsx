import { cn } from "@web/lib/utils";
import type { ComponentPropsWithoutRef, ReactNode } from "react";

/**
 * The frosted-glass surface every bento tile is built on (DESIGN.md §2).
 * Translucent dark fill + backdrop blur + hairline border + top-edge highlight,
 * floated on a soft shadow. The wallpaper reads faintly through it.
 */
export function GlassCard({ className, ...props }: ComponentPropsWithoutRef<"section">) {
  return <section className={cn("glass", className)} {...props} />;
}

interface TileHeaderProps {
  /** Small-caps section label, e.g. `LOCALHOST` (DESIGN.md §5). */
  label: string;
  /** Optional leading icon. */
  icon?: ReactNode;
  /** Optional trailing affordance (a count, `EDIT`, `QUICK LAUNCH`, …). */
  trailing?: ReactNode;
  className?: string;
}

/** The shared tile header: a muted, letter-spaced label with an optional affordance. */
export function TileHeader({ label, icon, trailing, className }: TileHeaderProps) {
  return (
    <header className={cn("flex items-center justify-between gap-3", className)}>
      <span className="flex items-center gap-2 font-medium text-[0.7rem] text-muted-foreground uppercase tracking-[0.2em]">
        {icon}
        {label}
      </span>
      {trailing && (
        <span className="font-medium text-[0.68rem] text-muted-foreground/80 uppercase tracking-[0.18em]">
          {trailing}
        </span>
      )}
    </header>
  );
}
