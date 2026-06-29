import { GlassCard, TileHeader } from "@web/components/ui/glass-card";
import { CloudSun, LayoutGrid, Music, Pin, Server } from "lucide-react";

/**
 * The bento dashboard shell: tall left rail (localhost), centre stack
 * (weather + now-playing → clock → pinned), tall right rail (shortcuts).
 * Tiles other than the centre clock/search are styled placeholders here — their
 * live content arrives in later phases (PLAN.md 4–7).
 */
export function Dashboard() {
  return (
    <main className="bento relative">
      <GlassCard className="flex flex-col gap-5 p-6">
        <TileHeader
          label="Localhost"
          icon={<Server className="size-3.5" />}
          trailing="0 / 0 online"
        />
        <PlaceholderRows rows={6} />
      </GlassCard>

      <div className="bento-centre">
        <div className="bento-centre-top">
          <GlassCard className="flex flex-col gap-5 p-6">
            <TileHeader label="Weather" icon={<CloudSun className="size-3.5" />} trailing="—" />
            <PlaceholderBlock className="h-16" />
          </GlassCard>
          <GlassCard className="flex flex-col gap-5 p-6">
            <TileHeader label="Now Playing" icon={<Music className="size-3.5" />} />
            <PlaceholderBlock className="h-16" />
          </GlassCard>
        </div>

        <GlassCard className="flex flex-col items-center justify-center gap-4 p-8">
          <ClockPlaceholder />
        </GlassCard>

        <GlassCard className="flex flex-col gap-4 p-6">
          <TileHeader label="Pinned" icon={<Pin className="size-3.5" />} trailing="Quick launch" />
          <PlaceholderIconRow count={8} />
        </GlassCard>
      </div>

      <GlassCard className="flex flex-col gap-6 p-6">
        <TileHeader label="Shortcuts" icon={<LayoutGrid className="size-3.5" />} trailing="Edit" />
        <PlaceholderGroup label="Development" />
        <PlaceholderGroup label="Work" />
      </GlassCard>
    </main>
  );
}

/** A faint placeholder block — reads as "content lives here" without looking broken. */
function PlaceholderBlock({ className }: { className?: string }) {
  return <div className={`rounded-xl bg-foreground/[0.04] ${className ?? ""}`} />;
}

/** A range `[0, 1, … n-1]` to map over — values are stable keys (no array-index key). */
function range(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i);
}

/** Hairline-divided list rows, mirroring the localhost rail's shape. */
function PlaceholderRows({ rows }: { rows: number }) {
  return (
    <div className="flex flex-col">
      {range(rows).map((n) => (
        <div
          key={n}
          className="flex items-center gap-3 border-border border-b py-3.5 last:border-b-0"
        >
          <div className="h-3 w-24 rounded bg-foreground/[0.07]" />
          <div className="ml-auto h-3 w-12 rounded bg-foreground/[0.05]" />
        </div>
      ))}
    </div>
  );
}

/** A row of icon-sized placeholders (pinned strip). */
function PlaceholderIconRow({ count }: { count: number }) {
  return (
    <div className="flex flex-wrap gap-3">
      {range(count).map((n) => (
        <div key={n} className="size-11 rounded-xl bg-foreground/[0.05]" />
      ))}
    </div>
  );
}

/** A labelled shortcut group: section label + a grid of icon placeholders. */
function PlaceholderGroup({ label }: { label: string }) {
  return (
    <div className="flex flex-col gap-3">
      <span className="font-medium text-[0.68rem] text-muted-foreground/80 uppercase tracking-[0.18em]">
        {label}
      </span>
      <PlaceholderIconRow count={4} />
    </div>
  );
}

/** A static stand-in for the live clock + search (real versions land in items 3–4). */
function ClockPlaceholder() {
  return (
    <div className="flex flex-col items-center gap-2 text-foreground/30">
      <span className="font-display text-7xl tracking-tight tabular-nums">00:00</span>
    </div>
  );
}
