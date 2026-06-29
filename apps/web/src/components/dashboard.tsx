import { SearchBar } from "@web/components/search-bar";
import { ClockTile } from "@web/components/tiles/clock-tile";
import { NowPlayingTile } from "@web/components/tiles/now-playing-tile";
import { PinnedTile } from "@web/components/tiles/pinned-tile";
import { ServicesTile } from "@web/components/tiles/services-tile";
import { ShortcutsTile } from "@web/components/tiles/shortcuts-tile";
import { GlassCard } from "@web/components/ui/glass-card";
import { WeatherTile } from "@web/components/tiles/weather-tile";
import type { CSSProperties } from "react";

/** Sequences a tile's entrance animation (see `--stagger` in index.css). */
const stagger = (index: number): CSSProperties => ({ "--stagger": index }) as CSSProperties;

/**
 * The bento dashboard shell: tall left rail (localhost), centre stack
 * (weather + now-playing → clock → pinned), tall right rail (shortcuts).
 * All tiles are now live except the pinned strip (Phase 5+).
 */
export function Dashboard() {
  return (
    <main className="bento relative">
      <ServicesTile style={stagger(0)} />

      <div className="bento-centre">
        <div className="bento-centre-top">
          <WeatherTile style={stagger(1)} />
          <NowPlayingTile style={stagger(2)} />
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
