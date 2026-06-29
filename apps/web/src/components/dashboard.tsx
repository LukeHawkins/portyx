import { SearchBar } from "@web/components/search-bar";
import { ClockTile } from "@web/components/tiles/clock-tile";
import { PinnedTile } from "@web/components/tiles/pinned-tile";
import { ServicesTile } from "@web/components/tiles/services-tile";
import { ShortcutsTile } from "@web/components/tiles/shortcuts-tile";
import { GlassCard, TileHeader } from "@web/components/ui/glass-card";
import { CloudSun, Music } from "lucide-react";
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

        <PinnedTile style={stagger(3)} />
      </div>

      <ShortcutsTile style={stagger(1)} />
    </main>
  );
}

/** A faint placeholder block — reads as "content lives here" without looking broken. */
function PlaceholderBlock({ className }: { className?: string }) {
  return <div className={`rounded-xl bg-foreground/[0.04] ${className ?? ""}`} />;
}
