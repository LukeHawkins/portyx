/**
 * The 3 looks and the per-tile switches. A look is a named set of hidden tiles; the stored truth is
 * `Settings.hiddenTiles`. ABSENT means nothing is hidden (the Full look), so an existing config or an
 * old export shows the dashboard it always showed. The welcome card pre-selects DEFAULT_LOOK for a
 * new user. The clock card (greeting, time, date, search, Settings) is never hideable.
 */

/** Built-in tiles a user may switch off. */
export const HIDEABLE_TILES = [
  "todo",
  "localhost",
  "quick-launch",
  "weather",
  "now-playing",
  "shortcuts",
] as const;
export type HideableTile = (typeof HIDEABLE_TILES)[number];

/** The hidden tiles of each look. */
export const LOOKS = {
  calm: HIDEABLE_TILES,
  balanced: ["localhost", "now-playing", "quick-launch"],
  full: [],
} as const satisfies Record<string, readonly HideableTile[]>;
export type LookId = keyof typeof LOOKS;
export const LOOK_IDS = ["calm", "balanced", "full"] as const satisfies readonly LookId[];

/** The look pre-selected in the welcome card for a new user. */
export const DEFAULT_LOOK: LookId = "balanced";

/** The look that hides exactly these tiles (order does not matter), or "custom". */
export function lookOf(hidden: readonly HideableTile[] | undefined): LookId | "custom" {
  const set = new Set(hidden ?? []);
  for (const id of LOOK_IDS) {
    const tiles: readonly HideableTile[] = LOOKS[id];
    if (tiles.length === set.size && tiles.every((t) => set.has(t))) return id;
  }
  return "custom";
}
