import { expect, test } from "bun:test";
import type { WidgetInfo, WidgetManifest } from "@shared";
import { placeWidgets, REPLACED_TILE_CLASS } from "@web/widgets/placement";

function widget(
  id: string,
  manifest: Partial<WidgetManifest> | null,
  rest: Partial<WidgetInfo> = {},
): WidgetInfo {
  return {
    id,
    manifest: manifest === null ? null : { title: id, ...manifest },
    enabled: true,
    frameUrl: `/widgets/${id}/frame?v=1`,
    error: null,
    ...rest,
  };
}

const ids = (list: WidgetInfo[]) => list.map((w) => w.id);

test("a widget with no slot joins the end of the right column", () => {
  const p = placeWidgets([widget("a", {}), widget("b", {})]);
  expect(ids(p.right)).toEqual(["a", "b"]);
  expect(p.left).toEqual([]);
  expect(p.centre).toEqual([]);
});

test("slot puts a widget at the end of the left, centre or right column", () => {
  const p = placeWidgets([
    widget("l", { slot: "left" }),
    widget("c", { slot: "centre" }),
    widget("r", { slot: "right" }),
  ]);
  expect(ids(p.left)).toEqual(["l"]);
  expect(ids(p.centre)).toEqual(["c"]);
  expect(ids(p.right)).toEqual(["r"]);
});

test("replaces takes a built-in tile's place and joins no column", () => {
  const p = placeWidgets([widget("mytodo", { replaces: "todo", slot: "left" })]);
  expect(p.replaced.todo?.id).toBe("mytodo");
  expect(p.left).toEqual([]);
  expect(p.right).toEqual([]);
});

test("a second widget for the same tile joins its slot instead", () => {
  const p = placeWidgets([
    widget("first", { replaces: "weather" }),
    widget("second", { replaces: "weather", slot: "centre" }),
  ]);
  expect(p.replaced.weather?.id).toBe("first");
  expect(ids(p.centre)).toEqual(["second"]);
});

test("a disabled widget is not placed", () => {
  const p = placeWidgets([widget("off", { replaces: "todo" }, { enabled: false })]);
  expect(p.replaced.todo).toBeUndefined();
  expect(ids(p.right)).toEqual([]);
});

test("a widget with no valid manifest joins the right column to show its error", () => {
  const p = placeWidgets([
    widget("broken", null, { frameUrl: null, error: "widget.json is missing." }),
  ]);
  expect(ids(p.right)).toEqual(["broken"]);
});

test("a widget with replaces clock takes the clock face and joins no column", () => {
  const p = placeWidgets([widget("face", { replaces: "clock" })]);
  expect(p.replaced.clock?.id).toBe("face");
  expect(p.left).toEqual([]);
  expect(p.centre).toEqual([]);
  expect(p.right).toEqual([]);
});

test("the clock replacement keeps the clock card's tile class", () => {
  expect(REPLACED_TILE_CLASS.clock).toBe("tile-clock");
});

test("a folder with an invalid name gets no tile in any place, a valid one with an error keeps its tile", () => {
  const p = placeWidgets([
    widget("Bad Name", null, { error: "The folder name is not a valid widget id." }),
    widget("9lives", { slot: "left" }),
    widget("Upper", { replaces: "clock" }),
    widget("a".repeat(41), { slot: "centre" }),
    widget("broken", null, { error: "widget.json is missing." }),
  ]);
  expect(p.replaced).toEqual({});
  expect(ids(p.left)).toEqual([]);
  expect(ids(p.centre)).toEqual([]);
  expect(ids(p.right)).toEqual(["broken"]);
});
