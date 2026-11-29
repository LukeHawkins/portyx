import type { HideableTile, ReplaceableTile, WidgetInfo, WidgetSlot } from "@shared";
import { lookOf, WIDGETS_MAX } from "@shared";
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
import { useCalmWake } from "@web/lib/use-calm-wake";
import { useHiddenTiles } from "@web/lib/use-look";
import { cn } from "@web/lib/utils";
import { useUiStore } from "@web/store/ui";
import { useWidgetPlacement, WidgetsLoader } from "@web/widgets/placement";
import { WidgetFace, WidgetTile } from "@web/widgets/widget-tile";
import { type CSSProperties, memo, type ReactNode, useRef } from "react";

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

/**
 * The query of each tile, in cascade order. A tile the user switched off does not ask for its data
 * (`enabled: false`). The shortcuts query stays on: the search bar uses it.
 */
const queries = (hidden: ReadonlySet<HideableTile>) =>
  [
    { queryKey: ["config"], queryFn: fetchConfig },
    { queryKey: ["shortcuts"], queryFn: fetchShortcuts },
    { queryKey: ["todos"], queryFn: fetchTodos, enabled: !hidden.has("todo") },
    { queryKey: ["services"], queryFn: fetchServices, enabled: !hidden.has("localhost") },
    { queryKey: ["weather"], queryFn: fetchWeather, enabled: !hidden.has("weather") },
    { queryKey: ["nowplaying"], queryFn: fetchNowPlaying, enabled: !hidden.has("now-playing") },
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
  calm,
  onSettingsOpen,
}: {
  widget: WidgetInfo | undefined;
  revealed: boolean;
  /** The Calm look: no tick marks (the `showClockSweep` setting is not changed). */
  calm: boolean;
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
      {!widget && !calm && <MemoClockSweep />}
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
  const hidden = useHiddenTiles();
  const [configReady, shortcutsReady, todosReady, servicesReady, weatherReady, nowplayingReady] =
    useQueries({ queries: [...queries(hidden)], combine: combinePending });
  const look = lookOf([...hidden]);
  const calm = look === "calm";
  const root = useRef<HTMLElement>(null);
  useCalmWake(root, calm);

  // While the daemon stream is down the live tiles (services, Now Playing) show their
  // last values: dim them (CSS, `.live-wrap[data-live="off"]`) so they do not read as current.
  const live = useUiStore((s) => (s.connected ? "on" : "off"));

  const placement = useWidgetPlacement();
  // A widget in the place of a built-in tile, or that tile itself.
  // A tile the user switched off is not rendered, and neither is a widget that replaces it.
  const slotTile = (name: ReplaceableTile, index: number, builtIn: ReactNode): ReactNode => {
    if (name !== "clock" && hidden.has(name)) return null;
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
  // A tile that is switched off has nothing to wait for.
  const shown = useReveal([
    configReady, // CLOCK
    shortcutsReady || hidden.has("quick-launch"), // PINNED
    todosReady || hidden.has("todo"), // TODO
    servicesReady || hidden.has("localhost"), // SERVICES
    weatherReady || hidden.has("weather"), // WEATHER
    nowplayingReady || hidden.has("now-playing"), // NOW_PLAYING
    shortcutsReady || hidden.has("shortcuts"), // SHORTCUTS
  ]);

  // Reveal props for a tile: its layout/tile class + the reveal toggle + the
  // stagger delay (applied to the entrance once `is-revealed` triggers it).
  const tile = (index: number, className: string): { className: string; style: CSSProperties } => ({
    className: cn(className, "tile-reveal", shown[index] && "is-revealed"),
    style: DELAY_STYLES[index],
  });

  // Which tiles take part in the layout. The CSS reads these as data attributes (see index.css).
  const showTodo = !hidden.has("todo");
  const showServices = !hidden.has("localhost");
  const showPinned = !hidden.has("quick-launch");
  const showWeather = !hidden.has("weather");
  const showNowPlaying = !hidden.has("now-playing");
  const showShortcuts = !hidden.has("shortcuts");
  const leftCount = Number(showTodo) + Number(showServices) + placement.left.length;
  const rightCount = Number(showShortcuts) + placement.right.length;
  const topCount = Number(showWeather) + Number(showNowPlaying);
  // The wide-window columns: l (left), c (centre, always there), r (right).
  const layout = `${leftCount > 0 ? "l" : ""}c${rightCount > 0 ? "r" : ""}`;
  // The centre column stacks Quick Launch, the clock and the weather row. It is "p", "t", both
  // ("pt") or neither ("none"); the clock takes the spare height.
  const stack = showPinned ? (topCount > 0 ? "pt" : "p") : topCount > 0 ? "t" : "none";
  // A tablet window has two columns. Outside Full the clock spans both, then come the weather row,
  // the to-do and localhost tiles, and Shortcuts last. A tile that would sit alone in its row spans
  // both columns.
  const weatherRow = [showWeather && "weather", showNowPlaying && "now-playing"].filter(Boolean);
  const railRow = [showTodo && "todo", showServices && "services", showShortcuts && "shortcuts"];
  const rail = railRow.filter(Boolean);
  const tabletSpan =
    look === "full"
      ? []
      : [
          ...(weatherRow.length === 1 ? weatherRow : []),
          ...(rail.length % 2 === 1 ? [rail[rail.length - 1]] : []),
        ];

  return (
    <main
      ref={root}
      className="bento relative"
      data-look={look}
      data-layout={layout}
      data-stack={stack}
      data-tablet-span={tabletSpan.length > 0 ? tabletSpan.join(" ") : undefined}
    >
      {leftCount > 0 && (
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
              <TileBoundary
                className="tile-services"
                queryKey={["services"]}
                queryFn={fetchServices}
              >
                <MemoServicesTile {...tile(SERVICES, "tile-services")} />
              </TileBoundary>
            </div>,
          )}
          {columnTiles(placement.left, "left")}
        </div>
      )}

      <div
        className="bento-centre"
        data-stack={stack}
        data-widgets={placement.centre.length > 0 ? "" : undefined}
      >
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
            calm={calm}
            onSettingsOpen={onSettingsOpen}
          />
        </TileBoundary>

        {topCount > 0 && (
          <div className="bento-centre-top" data-count={topCount}>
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
        )}
        {columnTiles(placement.centre, "centre")}
      </div>

      {rightCount > 0 && (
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
      )}
      <WidgetsLoader />
    </main>
  );
}
