import type { ReplaceableTile, WidgetInfo, WidgetSlot } from "@shared";
import { DaemonIcon } from "@web/components/ui/daemon-icon";
import { GlassCard, TileHeader } from "@web/components/ui/glass-card";
import { focusRing } from "@web/components/ui/settings-primitives";
import { cn } from "@web/lib/utils";
import { REPLACED_TILE_CLASS } from "@web/widgets/placement";
import { WidgetIdContext } from "@web/widgets/widget-id-context";
import { useWidgetModule } from "@web/widgets/widget-module";
import { Component, type CSSProperties, memo, type ReactNode } from "react";

/** A calm message card body: what is wrong, in one sentence, with an optional retry. */
function WidgetProblem({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 text-sm">
      <p className="text-foreground/80">This widget has a problem.</p>
      <p className="break-words text-muted-foreground">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className={`cursor-pointer rounded-lg border border-border bg-foreground/[0.04] px-2.5 py-1 font-medium text-foreground text-xs transition-colors hover:bg-foreground/[0.08] ${focusRing}`}
        >
          Retry
        </button>
      )}
    </div>
  );
}

/**
 * Contains a widget that throws while it renders: its tile body shows the error message, and the
 * tile header and the rest of the dashboard stay. It resets when `resetKey` (the loaded component,
 * which is new after each file change) changes, so saving a fixed file recovers the tile at once.
 */
export class WidgetBoundary extends Component<
  { resetKey: unknown; children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown) {
    console.error("portyx: a widget failed to render", error);
  }

  componentDidUpdate(prev: { resetKey: unknown }) {
    if (this.state.error && !Object.is(prev.resetKey, this.props.resetKey)) this.retry();
  }

  retry = () => this.setState({ error: null });

  render() {
    if (this.state.error) {
      return <WidgetProblem message={this.state.error.message} onRetry={this.retry} />;
    }
    return this.props.children;
  }
}

/** The body of a widget tile that has a module: loading, the component, or a load error. */
function WidgetBody({ widget }: { widget: WidgetInfo }) {
  const loaded = useWidgetModule(widget.moduleUrl);
  const title = widget.manifest?.title ?? widget.id;
  if (loaded.status === "error") return <WidgetProblem message={loaded.message} />;
  if (loaded.status === "loading")
    return <p className="text-muted-foreground/70 text-sm">Loading…</p>;
  const { Component: Tile } = loaded;
  return (
    <WidgetBoundary resetKey={Tile}>
      <WidgetIdContext.Provider value={widget.id}>
        <Tile id={widget.id} title={title} />
      </WidgetIdContext.Provider>
    </WidgetBoundary>
  );
}

/** What a widget shows in a body: its error, a load message, or the widget itself. */
function WidgetContent({ widget }: { widget: WidgetInfo }) {
  if (widget.error !== null) return <WidgetProblem message={widget.error} />;
  if (widget.moduleUrl === null) return <WidgetProblem message="The widget did not compile." />;
  return <WidgetBody widget={widget} />;
}

/**
 * A widget that replaces the clock face: only the body, in the place of the greeting, time and
 * date. The clock card (its search bar and controls strip) is drawn by the dashboard around it.
 */
export const WidgetFace = memo(function WidgetFace({ widget }: { widget: WidgetInfo }) {
  return (
    <div className="tile-widget-body flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
      <WidgetContent widget={widget} />
    </div>
  );
});

interface WidgetTileProps {
  widget: WidgetInfo;
  /** The built-in tile this widget takes the place of, if any (also gives it that tile's classes). */
  replaces?: ReplaceableTile;
  /** The column this widget joins at the end, when it replaces nothing. */
  slot?: WidgetSlot;
  style?: CSSProperties;
}

/**
 * One user widget as a dashboard tile: the same glass card and header as a built-in tile, the
 * widget body inside. Theme hooks: `.tile-widget`, `.tile-widget-<id>`, and for a replacing widget
 * also the class of the tile it replaced (for example `.tile-todo`). The tile always renders, also
 * when the widget cannot load: the body then shows the error.
 */
export const WidgetTile = memo(function WidgetTile({
  widget,
  replaces,
  slot,
  style,
}: WidgetTileProps) {
  const title = widget.manifest?.title ?? widget.id;
  const icon = widget.manifest?.icon;
  return (
    <GlassCard
      className={cn(
        "tile-widget",
        `tile-widget-${widget.id}`,
        replaces && REPLACED_TILE_CLASS[replaces],
        "tile-reveal is-revealed flex min-h-0 flex-col gap-4 p-6",
      )}
      style={style}
      data-widget-slot={replaces ? undefined : slot}
      data-widget-replaces={replaces}
    >
      <TileHeader
        label={title}
        icon={icon ? <DaemonIcon icon={icon} className="size-3.5" /> : undefined}
      />
      <div className="tile-widget-body flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
        <WidgetContent widget={widget} />
      </div>
    </GlassCard>
  );
});
