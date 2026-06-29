import { SearchBar } from "@web/components/search-bar";
import { ClockTile } from "@web/components/tiles/clock-tile";
import { ServicesTile } from "@web/components/tiles/services-tile";
import { ShortcutsTile } from "@web/components/tiles/shortcuts-tile";
import { GlassCard, TileHeader } from "@web/components/ui/glass-card";
import { CloudSun, Music, Pin } from "lucide-react";
import type { CSSProperties } from "react";

/** Sequences a tile's entrance animation (see `--stagger` in index.css). */
const stagger = (index: number): CSSProperties => ({ "--stagger": index }) as CSSProperties;

/**
 * The bento dashboard shell: tall left rail (localhost), centre stack
 * (weather + now-playing → clock → pinned), tall right rail (shortcuts).
 * Localhost, clock/search, and shortcuts are live; weather, now-playing, and the
 * pinned strip are styled placeholders until their phases land (PLAN.md 4–8).
 */
export function Dashboard() {
  return (
    <main className="bento relative">
      <ServicesTile style={stagger(0)} />

      <div className="bento-centre">
        <div className="bento-centre-top">
          <GlassCard className="flex flex-col gap-5 p-6" style={stagger(1)}>
            <TileHeader label="Weather" icon={<CloudSun className="size-3.5" />} trailing="—" />
            <PlaceholderBlock className="h-16" />
          </GlassCard>
          <GlassCard className="flex flex-col gap-5 p-6" style={stagger(2)}>
            <TileHeader label="Now Playing" icon={<Music className="size-3.5" />} />
            <PlaceholderBlock className="h-16" />
          </GlassCard>
        </div>

        <GlassCard className="flex flex-col gap-6 p-8" style={stagger(2)}>
          <ClockTile />
          <SearchBar />
        </GlassCard>

        <GlassCard className="flex flex-col gap-4 p-6" style={stagger(3)}>
          <TileHeader label="Pinned" icon={<Pin className="size-3.5" />} trailing="Quick launch" />
          <PlaceholderIconRow count={8} />
        </GlassCard>
      </div>

      <ShortcutsTile style={stagger(1)} />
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
