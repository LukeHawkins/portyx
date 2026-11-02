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
import { type CSSProperties, memo } from "react";
import { TileErrorBoundary } from "@web/components/tile-error-boundary";

// Cascade order. Each tile's entrance fires when its *own* query settles (see
// useReveal); the index only spaces the cascade by 30ms steps so tiles that go
// ready together still ripple in rather than snapping in as one block.
const CLOCK = 0;
const PINNED = 1;
const TODO = 2;
const SERVICES = 3;
const WEATHER = 4;
const NOW_PLAYING = 5;
const SHORTCUTS = 6;

/** Stable per-tile style objects (30 ms cascade), so memoised tiles skip re-renders. */
const REVEAL_STEP_MS = 30;
const DELAY_STYLES: CSSProperties[] = Array.from({ length: 7 }, (_, i) => ({
  animationDelay: `${i * REVEAL_STEP_MS}ms`,
}));

const MemoClockTile = memo(ClockTile);
const MemoClockSweep = memo(ClockSweep);
const MemoTodoTile = memo(TodoTile);
const MemoServicesTile = memo(ServicesTile);
const MemoWeatherTile = memo(WeatherTile);
const MemoNowPlayingTile = memo(NowPlayingTile);
const MemoPinnedTile = memo(PinnedTile);
const MemoShortcutsTile = memo(ShortcutsTile);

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
    style: DELAY_STYLES[index],
  });

  return (
    <main className="bento relative">
      <div className="bento-left">
        <TileErrorBoundary className="tile-todo">
          <MemoTodoTile {...tile(TODO, "tile-todo")} />
        </TileErrorBoundary>
        <TileErrorBoundary className="tile-services">
          <MemoServicesTile {...tile(SERVICES, "tile-services")} />
        </TileErrorBoundary>
      </div>

      <div className="bento-centre">
        <TileErrorBoundary className="tile-pinned">
          <MemoPinnedTile {...tile(PINNED, "tile-pinned")} />
        </TileErrorBoundary>

        <TileErrorBoundary className="tile-clock">
          <GlassCard {...tile(CLOCK, "tile-clock relative flex flex-col gap-6 p-8")}>
            <MemoClockSweep />
            <div className="absolute top-4 right-4 z-10">
              <ControlsStrip onSettingsOpen={onSettingsOpen} />
            </div>
            <MemoClockTile />
            <SearchBar />
          </GlassCard>
        </TileErrorBoundary>

        <div className="bento-centre-top">
          <TileErrorBoundary className="tile-weather">
            <MemoWeatherTile {...tile(WEATHER, "tile-weather")} />
          </TileErrorBoundary>
          <TileErrorBoundary className="tile-now-playing">
            <MemoNowPlayingTile {...tile(NOW_PLAYING, "tile-now-playing")} />
          </TileErrorBoundary>
        </div>
      </div>

      <TileErrorBoundary className="tile-shortcuts">
        <MemoShortcutsTile {...tile(SHORTCUTS, "tile-shortcuts")} />
      </TileErrorBoundary>
    </main>
  );
}
