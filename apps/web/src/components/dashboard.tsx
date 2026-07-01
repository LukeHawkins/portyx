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
import { useReveal } from "@web/hooks/use-reveal";
import {
  fetchConfig,
  fetchNowPlaying,
  fetchServices,
  fetchShortcuts,
  fetchTodos,
  fetchWeather,
} from "@web/lib/api";
import { cn } from "@web/lib/utils";
import { useQueries } from "@tanstack/react-query";
import type { CSSProperties } from "react";

// Cascade order. Each tile's entrance fires when its *own* query settles (see
// useReveal); the index only spaces the cascade by 90ms steps so tiles that go
// ready together still ripple in rather than snapping in as one block.
const CLOCK = 0;
const PINNED = 1;
const TODO = 2;
const SERVICES = 3;
const WEATHER = 4;
const NOW_PLAYING = 5;
const SHORTCUTS = 6;

/**
 * The bento dashboard shell: tall left rail split in two (to-do over localhost),
 * centre stack (pinned quick-launch → clock → weather + now-playing), tall right
 * rail (shortcuts).
 *
 * The tile queries are subscribed here (as well as inside each tile — TanStack
 * dedupes by key) purely to drive the entrance: a tile reveals the moment its
 * backing query has content, so the animation always plays over real data.
 */
export function Dashboard({ onSettingsOpen }: { onSettingsOpen: () => void }) {
  const [config, shortcuts, todos, services, weather, nowplaying] = useQueries({
    queries: [
      { queryKey: ["config"], queryFn: fetchConfig },
      { queryKey: ["shortcuts"], queryFn: fetchShortcuts },
      { queryKey: ["todos"], queryFn: fetchTodos },
      { queryKey: ["services"], queryFn: fetchServices },
      { queryKey: ["weather"], queryFn: fetchWeather },
      { queryKey: ["nowplaying"], queryFn: fetchNowPlaying },
    ],
  });

  // Per-tile readiness in cascade order. `isPending` is false once a query has
  // settled (success or error). The shortcuts query feeds both the pinned strip
  // and the shortcuts rail; the clock is anchored on config (for the greeting).
  const shown = useReveal([
    !config.isPending, // CLOCK
    !shortcuts.isPending, // PINNED
    !todos.isPending, // TODO
    !services.isPending, // SERVICES
    !weather.isPending, // WEATHER
    !nowplaying.isPending, // NOW_PLAYING
    !shortcuts.isPending, // SHORTCUTS
  ]);

  // Reveal props for a tile: its layout/tile class + the reveal toggle + the
  // stagger delay (applied to the entrance once `is-revealed` triggers it).
  const tile = (index: number, className: string): { className: string; style: CSSProperties } => ({
    className: cn(className, "tile-reveal", shown[index] && "is-revealed"),
    style: { animationDelay: `${index * 90}ms` },
  });

  return (
    <main className="bento relative">
      <div className="bento-left">
        <TodoTile {...tile(TODO, "tile-todo")} />
        <ServicesTile {...tile(SERVICES, "tile-services")} />
      </div>

      <div className="bento-centre">
        <PinnedTile {...tile(PINNED, "tile-pinned")} />

        <GlassCard
          {...tile(CLOCK, "tile-clock relative flex flex-col gap-6 p-8")}
        >
          <ClockSweep />
          <div className="absolute top-4 right-4 z-10">
            <ControlsStrip onSettingsOpen={onSettingsOpen} />
          </div>
          <ClockTile />
          <SearchBar />
        </GlassCard>

        <div className="bento-centre-top">
          <WeatherTile {...tile(WEATHER, "tile-weather")} />
          <NowPlayingTile {...tile(NOW_PLAYING, "tile-now-playing")} />
        </div>
      </div>

      <ShortcutsTile {...tile(SHORTCUTS, "tile-shortcuts")} />
    </main>
  );
}
