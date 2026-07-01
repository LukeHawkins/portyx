import { ControlsStrip } from "@web/components/controls-strip";
import { SearchBar } from "@web/components/search-bar";
import { ClockSweep, ClockTile } from "@web/components/tiles/clock-tile";
import { NowPlayingTile } from "@web/components/tiles/now-playing-tile";
import { PinnedTile } from "@web/components/tiles/pinned-tile";
import { ServicesTile } from "@web/components/tiles/services-tile";
import { ShortcutsTile } from "@web/components/tiles/shortcuts-tile";
import { TodoTile } from "@web/components/tiles/todo-tile";
import { WeatherTile } from "@web/components/tiles/weather-tile";
import { GlassCard } from "@web/components/ui/glass-card";
import type { CSSProperties } from "react";

/** Sequences a tile's entrance animation (see `--stagger` in index.css). */
const stagger = (index: number): CSSProperties => ({ "--stagger": index }) as CSSProperties;

/**
 * The bento dashboard shell: tall left rail split in two (to-do over localhost),
 * centre stack (pinned quick-launch → clock → weather + now-playing), tall right
 * rail (shortcuts).
 */
export function Dashboard({ onSettingsOpen }: { onSettingsOpen: () => void }) {
  return (
    <main className="bento relative">
      <div className="bento-left">
        <TodoTile style={stagger(0)} className="tile-todo" />
        <ServicesTile style={stagger(1)} className="tile-services" />
      </div>

      <div className="bento-centre">
        <PinnedTile style={stagger(1)} className="tile-pinned" />

        <GlassCard className="tile-clock relative flex flex-col gap-6 p-8" style={stagger(2)}>
          <ClockSweep />
          <div className="absolute top-4 right-4 z-10">
            <ControlsStrip onSettingsOpen={onSettingsOpen} />
          </div>
          <ClockTile />
          <SearchBar />
        </GlassCard>

        <div className="bento-centre-top">
          <WeatherTile style={stagger(3)} className="tile-weather" />
          <NowPlayingTile style={stagger(3)} className="tile-now-playing" />
        </div>
      </div>

      <ShortcutsTile style={stagger(1)} className="tile-shortcuts" />
    </main>
  );
}
