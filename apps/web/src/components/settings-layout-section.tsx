import {
  HIDEABLE_TILES,
  type HideableTile,
  LOOKS,
  type LookId,
  lookOf,
  type PortyxConfig,
} from "@shared";
import { LookPicker } from "@web/components/look-picker";
import { SectionLabel } from "@web/components/ui/settings-primitives";
import { ToggleRow } from "@web/components/ui/toggle-row";
import type { patchConfig } from "@web/lib/api";

/** The name of each tile in the switch list. */
export const TILE_LABELS: Record<HideableTile, string> = {
  todo: "To do",
  localhost: "Localhost",
  "quick-launch": "Quick Launch",
  weather: "Weather",
  "now-playing": "Now Playing",
  shortcuts: "Shortcuts",
};

/**
 * Settings > Layout: pick a look, or switch single tiles on and off. A look sets the switches; a
 * switch that leaves no look matching shows "Custom". The clock card is always on. Saved at once.
 */
export function SettingsLayoutSection({
  configData,
  onPatch,
}: {
  configData: PortyxConfig | undefined;
  onPatch: (patch: Parameters<typeof patchConfig>[0]) => void;
}) {
  const hidden = configData?.settings.hiddenTiles ?? [];
  const look = lookOf(hidden);

  const pick = (id: LookId) => onPatch({ hiddenTiles: [...LOOKS[id]] });
  const toggle = (tile: HideableTile) => {
    const next = hidden.includes(tile) ? hidden.filter((t) => t !== tile) : [...hidden, tile];
    // Keep the list in the one fixed order, so the same switches always save the same array.
    onPatch({ hiddenTiles: HIDEABLE_TILES.filter((t) => next.includes(t)) });
  };

  return (
    <div id="settings-layout">
      <SectionLabel>Layout</SectionLabel>
      <div className="flex flex-col gap-4">
        <LookPicker value={look} onChange={pick} />
        <fieldset className="m-0 flex min-w-0 flex-col border-0 p-0">
          <legend className="sr-only">Tiles</legend>
          {HIDEABLE_TILES.map((tile) => (
            <ToggleRow
              key={tile}
              label={TILE_LABELS[tile]}
              checked={!hidden.includes(tile)}
              onToggle={() => toggle(tile)}
            />
          ))}
        </fieldset>
        <p className="px-1 text-[0.65rem] text-muted-foreground/50">
          The clock is always shown. In Calm, move the mouse to bring back the search bar and
          Settings.
        </p>
      </div>
    </div>
  );
}
