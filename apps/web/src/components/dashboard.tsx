import { ControlsStrip } from "@web/components/controls-strip";
import { SearchBar } from "@web/components/search-bar";
import { AssistantTile } from "@web/components/tiles/assistant-tile";
import { ClockTile } from "@web/components/tiles/clock-tile";
import { NowPlayingTile } from "@web/components/tiles/now-playing-tile";
import { PinnedTile } from "@web/components/tiles/pinned-tile";
import { ServicesTile } from "@web/components/tiles/services-tile";
import { ShortcutsTile } from "@web/components/tiles/shortcuts-tile";
import { WeatherTile } from "@web/components/tiles/weather-tile";
import { GlassCard } from "@web/components/ui/glass-card";
import type { CSSProperties } from "react";

/** Sequences a tile's entrance animation (see `--stagger` in index.css). */
const stagger = (index: number): CSSProperties => ({ "--stagger": index }) as CSSProperties;

/**
 * The bento dashboard shell: tall left rail (localhost), centre stack
 * (weather + now-playing → clock → assistant → pinned quick-launch), tall right
 * rail (shortcuts). All tiles are live as of Phase 9.
 */
export function Dashboard({ onSettingsOpen }: { onSettingsOpen: () => void }) {
  return (
    <main className="bento relative">
      <ServicesTile style={stagger(0)} />

      <div className="bento-centre">
        <div className="bento-centre-top">
          <WeatherTile style={stagger(1)} />
          <NowPlayingTile style={stagger(2)} />
        </div>

        <GlassCard className="relative flex flex-col gap-6 p-8" style={stagger(2)}>
          <div className="absolute top-4 right-4 z-10">
            <ControlsStrip onSettingsOpen={onSettingsOpen} />
          </div>
          <ClockTile />
          <SearchBar />
        </GlassCard>

        <AssistantTile style={stagger(3)} />

        <PinnedTile style={stagger(4)} />
      </div>

      <ShortcutsTile style={stagger(1)} />
    </main>
  );
}
