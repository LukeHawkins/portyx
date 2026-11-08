import { type ReplaceableTile, WIDGET_ID_PATTERN, type WidgetInfo } from "@shared";
import { useQuery } from "@tanstack/react-query";
import { fetchWidgets } from "@web/lib/api";

/** The `tile-*` class of each built-in tile a widget may replace (the theme hooks of that tile). */
export const REPLACED_TILE_CLASS: Record<ReplaceableTile, string> = {
  clock: "tile-clock",
  todo: "tile-todo",
  localhost: "tile-services",
  "quick-launch": "tile-pinned",
  weather: "tile-weather",
  "now-playing": "tile-now-playing",
  shortcuts: "tile-shortcuts",
};

/** Where the enabled widgets render. Plain data, so TanStack shares it structurally. */
export interface WidgetPlacement {
  /** A widget that takes the place of a built-in tile. The built-in tile is not rendered. */
  replaced: Partial<Record<ReplaceableTile, WidgetInfo>>;
  /** Widgets that join the end of a column, in the order the daemon lists them. */
  left: WidgetInfo[];
  centre: WidgetInfo[];
  right: WidgetInfo[];
}

export const NO_WIDGETS: WidgetPlacement = { replaced: {}, left: [], centre: [], right: [] };

/**
 * Sort the enabled widgets into their places. A widget with `replaces` takes that tile's place
 * (the first one listed wins; a later widget for the same tile joins its slot instead). Every other
 * widget joins the end of its `slot` column, default right. A widget with no valid manifest has
 * no slot, so it joins the right column and shows its error there. A folder whose name is not a
 * valid widget id gets no tile: the user cannot switch it off, so Settings > Widgets shows it with
 * its error instead.
 */
export function placeWidgets(widgets: WidgetInfo[]): WidgetPlacement {
  const placement: WidgetPlacement = { replaced: {}, left: [], centre: [], right: [] };
  for (const widget of widgets) {
    if (!widget.enabled || !WIDGET_ID_PATTERN.test(widget.id)) continue;
    const target = widget.manifest?.replaces;
    if (target && !placement.replaced[target]) {
      placement.replaced[target] = widget;
      continue;
    }
    const slot = widget.manifest?.slot ?? "right";
    placement[slot === "centre" ? "centre" : slot === "left" ? "left" : "right"].push(widget);
  }
  return placement;
}

const selectPlacement = (data: { widgets: WidgetInfo[] }) => placeWidgets(data.widgets);

/**
 * The widget placement from the `["widgets"]` query (seeded by GET /api/widgets, then kept live by
 * the `widgets` SSE event). Only `data` is read, so the caller re-renders when the placement
 * changes, not when the query loads or fails.
 */
export function useWidgetPlacement(): WidgetPlacement {
  const { data } = useQuery({
    queryKey: ["widgets"],
    queryFn: fetchWidgets,
    select: selectPlacement,
  });
  return data ?? NO_WIDGETS;
}
