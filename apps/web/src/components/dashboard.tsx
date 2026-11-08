import type { ReplaceableTile, WidgetInfo, WidgetSlot } from "@shared";
import { WIDGETS_MAX } from "@shared";
import { type QueryKey, useQueries, useQuery } from "@tanstack/react-query";
import { ControlsStrip } from "@web/components/controls-strip";
import { SearchBar } from "@web/components/search-bar";
import { TileErrorBoundary } from "@web/components/tile-error-boundary";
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
import { useUiStore } from "@web/store/ui";
import { useWidgetPlacement, WidgetsLoader } from "@web/widgets/placement";
import { WidgetFace, WidgetTile } from "@web/widgets/widget-tile";
import { type CSSProperties, memo, type ReactNode } from "react";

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

/** Widget tiles enter after the built-in cascade (seven steps), then one more step each. */
const WIDGET_DELAY_STYLES: CSSProperties[] = Array.from({ length: WIDGETS_MAX }, (_, i) => ({
  animationDelay: `${Math.min(DELAY_STYLES.length + i, 12) * REVEAL_STEP_MS}ms`,
}));

const MemoClockTile = memo(ClockTile);
const MemoClockSweep = memo(ClockSweep);
const MemoTodoTile = memo(TodoTile);
const MemoServicesTile = memo(ServicesTile);
const MemoWeatherTile = memo(WeatherTile);
const MemoNowPlayingTile = memo(NowPlayingTile);
const MemoPinnedTile = memo(PinnedTile);
const MemoShortcutsTile = memo(ShortcutsTile);

/** The reveal flag of each query, in the order of `QUERIES`: true once it has settled. */
const QUERIES = [
  { queryKey: ["config"], queryFn: fetchConfig },
  { queryKey: ["shortcuts"], queryFn: fetchShortcuts },
  { queryKey: ["todos"], queryFn: fetchTodos },
  { queryKey: ["services"], queryFn: fetchServices },
  { queryKey: ["weather"], queryFn: fetchWeather },
  { queryKey: ["nowplaying"], queryFn: fetchNowPlaying },
] as const;

/**
 * Reduce the six queries to their pending flags. TanStack shares the combined value
 * structurally, so Dashboard re-renders only when a flag flips, not on every data push.
 */
const combinePending = (results: { isPending: boolean }[]): boolean[] =>
  results.map((r) => !r.isPending);

/**
 * A tile's error boundary, reset by that tile's data. The data subscription lives here,
 * not in Dashboard: a push re-renders this small wrapper only, and `children` (the same
 * element as before) bails out.
 */
function TileBoundary({
  queryKey,
  queryFn,
  className,
  children,
}: {
  queryKey: QueryKey;
  queryFn: () => Promise<unknown>;
  className: string;
  children: ReactNode;
}) {
  const { data } = useQuery({ queryKey, queryFn });
  return (
    <TileErrorBoundary className={className} resetKey={data}>
      {children}
    </TileErrorBoundary>
  );
}

/**
 * The clock card: the clock face (or the widget that replaced it), the search bar and the
 * controls strip. It is memoised on the clock widget, so a change to any other widget (the
 * placement of the others) does not render it again: the card is thirteen fibers.
 */
function ClockCard({
  widget,
  revealed,
  onSettingsOpen,
}: {
  widget: WidgetInfo | undefined;
  revealed: boolean;
  onSettingsOpen: () => void;
}) {
  return (
    <GlassCard
      className={cn(
        widget
          ? cn(
              "tile-clock tile-widget",
              `tile-widget-${widget.id}`,
              "relative flex flex-col gap-6 p-8",
            )
          : "tile-clock relative flex flex-col gap-6 p-8",
        "tile-reveal",
        revealed && "is-revealed",
      )}
      style={DELAY_STYLES[CLOCK]}
      data-widget-replaces={widget ? "clock" : undefined}
    >
      {!widget && <MemoClockSweep />}
      <div className="controls-strip absolute top-4 right-4 z-10">
        <ControlsStrip onSettingsOpen={onSettingsOpen} />
      </div>
      {widget ? <WidgetFace key={widget.id} widget={widget} /> : <MemoClockTile />}
      <SearchBar />
    </GlassCard>
  );
}
const MemoClockCard = memo(ClockCard);

/**
 * The bento dashboard shell: tall left rail split in two (to-do over localhost),
 * centre stack (pinned quick-launch → clock → weather + now-playing), tall right
 * rail (shortcuts).
 *
 * User widgets (`apps/web/src/widgets/`) either take the place of a built-in tile (that tile
 * is then not rendered) or join the end of a column. The right column sits in `.bento-right`,
 * which is `display: contents` (the shortcuts tile stays a direct grid child, as themes expect)
 * until a widget joins that column.
 *
 * The tile queries are subscribed here (as well as inside each tile — TanStack
 * dedupes by key) purely to drive the entrance: a tile reveals the moment its
 * backing query has content, so the animation always plays over real data.
 */
export function Dashboard({ onSettingsOpen }: { onSettingsOpen: () => void }) {
  const [configReady, shortcutsReady, todosReady, servicesReady, weatherReady, nowplayingReady] =
    useQueries({ queries: [...QUERIES], combine: combinePending });

  // While the daemon stream is down the live tiles (services, Now Playing) show their
  // last values: dim them (CSS, `.live-wrap[data-live="off"]`) so they do not read as current.
  const live = useUiStore((s) => (s.connected ? "on" : "off"));

  const placement = useWidgetPlacement();
  // A widget in the place of a built-in tile, or that tile itself.
  const slotTile = (name: ReplaceableTile, index: number, builtIn: ReactNode): ReactNode => {
    const widget = placement.replaced[name];
    return widget ? (
      <WidgetTile key={widget.id} widget={widget} replaces={name} style={DELAY_STYLES[index]} />
    ) : (
      builtIn
    );
  };
  // A widget that replaces the clock takes only the face. The card keeps the search bar and the
  // controls strip (Settings), so a widget never locks the user out. The sweep belongs to the face.
  const clockWidget = placement.replaced.clock;
  // Widgets that join the end of a column.
  let added = 0;
  const columnTiles = (widgets: WidgetInfo[], slot: WidgetSlot): ReactNode[] =>
    widgets.map((widget) => (
      <WidgetTile
        key={widget.id}
        widget={widget}
        slot={slot}
        style={WIDGET_DELAY_STYLES[Math.min(added++, WIDGETS_MAX - 1)]}
      />
    ));

  // Per-tile readiness in cascade order. `isPending` is false once a query has
  // settled (success or error). The shortcuts query feeds both the pinned strip
  // and the shortcuts rail; the clock is anchored on config (for the greeting).
  const shown = useReveal([
    configReady, // CLOCK
    shortcutsReady, // PINNED
    todosReady, // TODO
    servicesReady, // SERVICES
    weatherReady, // WEATHER
    nowplayingReady, // NOW_PLAYING
    shortcutsReady, // SHORTCUTS
  ]);

  // Reveal props for a tile: its layout/tile class + the reveal toggle + the
  // stagger delay (applied to the entrance once `is-revealed` triggers it).
  const tile = (index: number, className: string): { className: string; style: CSSProperties } => ({
    className: cn(className, "tile-reveal", shown[index] && "is-revealed"),
    style: DELAY_STYLES[index],
  });

  return (
    <main className="bento relative">
      <div className="bento-left" data-widgets={placement.left.length > 0 ? "" : undefined}>
        {slotTile(
          "todo",
          TODO,
          <TileBoundary className="tile-todo" queryKey={["todos"]} queryFn={fetchTodos}>
            <MemoTodoTile {...tile(TODO, "tile-todo")} />
          </TileBoundary>,
        )}
        {slotTile(
          "localhost",
          SERVICES,
          <div className="live-wrap" data-live={live}>
            <TileBoundary className="tile-services" queryKey={["services"]} queryFn={fetchServices}>
              <MemoServicesTile {...tile(SERVICES, "tile-services")} />
            </TileBoundary>
          </div>,
        )}
        {columnTiles(placement.left, "left")}
      </div>

      <div className="bento-centre" data-widgets={placement.centre.length > 0 ? "" : undefined}>
        {slotTile(
          "quick-launch",
          PINNED,
          <TileBoundary className="tile-pinned" queryKey={["shortcuts"]} queryFn={fetchShortcuts}>
            <MemoPinnedTile {...tile(PINNED, "tile-pinned")} />
          </TileBoundary>,
        )}

        <TileBoundary className="tile-clock" queryKey={["config"]} queryFn={fetchConfig}>
          <MemoClockCard
            widget={clockWidget}
            revealed={shown[CLOCK] === true}
            onSettingsOpen={onSettingsOpen}
          />
        </TileBoundary>

        <div className="bento-centre-top">
          {slotTile(
            "weather",
            WEATHER,
            <TileBoundary className="tile-weather" queryKey={["weather"]} queryFn={fetchWeather}>
              <MemoWeatherTile {...tile(WEATHER, "tile-weather")} />
            </TileBoundary>,
          )}
          {slotTile(
            "now-playing",
            NOW_PLAYING,
            <div className="live-wrap" data-live={live}>
              <TileBoundary
                className="tile-now-playing"
                queryKey={["nowplaying"]}
                queryFn={fetchNowPlaying}
              >
                <MemoNowPlayingTile {...tile(NOW_PLAYING, "tile-now-playing")} />
              </TileBoundary>
            </div>,
          )}
        </div>
        {columnTiles(placement.centre, "centre")}
      </div>

      <div className="bento-right" data-widgets={placement.right.length > 0 ? "" : undefined}>
        {slotTile(
          "shortcuts",
          SHORTCUTS,
          <TileBoundary
            className="tile-shortcuts"
            queryKey={["shortcuts"]}
            queryFn={fetchShortcuts}
          >
            <MemoShortcutsTile {...tile(SHORTCUTS, "tile-shortcuts")} />
          </TileBoundary>,
        )}
        {columnTiles(placement.right, "right")}
      </div>
      <WidgetsLoader />
    </main>
  );
}
