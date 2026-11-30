import type { AccentColor, PortyxConfig } from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AiBackendSection } from "@web/components/settings-ai-section";
import { BackgroundSection } from "@web/components/settings-background-section";
import { SettingsBackupSection } from "@web/components/settings-backup-section";
import { KeyboardSection } from "@web/components/settings-keyboard-section";
import { SettingsLayoutSection } from "@web/components/settings-layout-section";
import { SettingsLocationSection } from "@web/components/settings-location-section";
import { SettingsSearchSection } from "@web/components/settings-search-section";
import {
  SettingsWidgetsSection,
  scrollToWidgetsSection,
} from "@web/components/settings-widgets-section";
import { ModalDialog } from "@web/components/ui/modal-dialog";
import { canSave, SaveButton } from "@web/components/ui/save-button";
import { focusRing, inputCls, SectionLabel } from "@web/components/ui/settings-primitives";
import { ToggleRow } from "@web/components/ui/toggle-row";
import { fetchConfig, patchConfig } from "@web/lib/api";
import { useUiStore } from "@web/store/ui";
import { Check, ChevronDown, X } from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";

/** Validation text under a field; shown only once the user changed something and the value is invalid. */
function FieldProblem({ id, text }: { id: string; text: string | null }) {
  if (!text) return null;
  return (
    <p id={id} role="alert" className="text-[0.65rem] text-destructive">
      {text}
    </p>
  );
}

/** Display name — saved on submit. */
function DisplayNameSection({
  configData,
  onPatch,
  pending,
}: {
  configData: PortyxConfig | undefined;
  onPatch: (patch: Parameters<typeof patchConfig>[0]) => void;
  pending: boolean;
}) {
  const [name, setName] = useState(configData?.settings.displayName ?? "");

  const dirty = name.trim() !== (configData?.settings.displayName ?? "").trim();

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canSave({ dirty, pending })) return;
    onPatch({ displayName: name.trim() });
  }

  return (
    <div>
      <SectionLabel>Your Name</SectionLabel>
      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Alex"
          aria-label="Display name"
          className={inputCls}
        />
        <div className="flex justify-end">
          <SaveButton dirty={dirty} pending={pending} />
        </div>
      </form>
    </div>
  );
}

/** Overlay dimming slider — saves immediately on drag. */
function OverlaySection({
  configData,
  onPatch,
}: {
  configData: PortyxConfig | undefined;
  onPatch: (patch: Parameters<typeof patchConfig>[0]) => void;
}) {
  const opacity = configData?.settings.overlayOpacity ?? 1;

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <SectionLabel>Overlay Dimming</SectionLabel>
        <span className="text-[0.65rem] text-muted-foreground/70 tabular-nums">
          {Math.round(opacity * 100)}%
        </span>
      </div>
      <input
        type="range"
        min="0"
        max="2"
        step="0.05"
        value={opacity}
        onChange={(e) => onPatch({ overlayOpacity: Number(e.target.value) })}
        aria-label="Overlay dimming"
        aria-valuetext={`${Math.round(opacity * 100)}%`}
        className="w-full cursor-pointer accent-accent"
      />
      <p className="mt-1.5 text-[0.65rem] text-muted-foreground/50">
        0% = transparent · 100% = default · 200% = double
      </p>
    </div>
  );
}

/** Refresh intervals form — services, nowPlaying, weather. Values in seconds for UX. */
function IntervalsSection({
  configData,
  onPatch,
  pending,
}: {
  configData: PortyxConfig | undefined;
  onPatch: (patch: Parameters<typeof patchConfig>[0]) => void;
  pending: boolean;
}) {
  const iv = configData?.settings.intervals;
  const [services, setServices] = useState(iv ? String(iv.services / 1000) : "5");
  const [nowPlaying, setNowPlaying] = useState(iv ? String(iv.nowPlaying / 1000) : "2");
  const [weather, setWeather] = useState(iv ? String(iv.weather / 1000) : "900");

  const toMs = (v: string) => (v.trim() === "" ? Number.NaN : Number(v) * 1000);
  const svcMs = toMs(services);
  const npMs = toMs(nowPlaying);
  const wxMs = toMs(weather);
  // Mirror the daemon's bounds (config-validation.ts) so a bad value is caught
  // here rather than bouncing off a 400: 1s floor for all, 5min ceiling for the
  // hot loops, 6h for weather.
  const inRange = (ms: number, max: number) => Number.isFinite(ms) && ms >= 1000 && ms <= max;
  const ivValid = inRange(svcMs, 300_000) && inRange(npMs, 300_000) && inRange(wxMs, 21_600_000);
  const ivDirty = svcMs !== iv?.services || npMs !== iv?.nowPlaying || wxMs !== iv?.weather;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!canSave({ dirty: ivDirty, valid: ivValid, pending })) return;
    onPatch({ intervals: { services: svcMs, nowPlaying: npMs, weather: wxMs } });
  }

  const ivProblem =
    ivDirty && !ivValid
      ? "Use a number of seconds: 1 to 300 for services and now playing, 1 to 21600 for weather."
      : null;

  const fields: Array<{ id: string; label: string; value: string; set: (v: string) => void }> = [
    { id: "settings-iv-services", label: "Services (s)", value: services, set: setServices },
    {
      id: "settings-iv-nowplaying",
      label: "Now Playing (s)",
      value: nowPlaying,
      set: setNowPlaying,
    },
    { id: "settings-iv-weather", label: "Weather (s)", value: weather, set: setWeather },
  ];

  return (
    <div>
      <SectionLabel>Refresh Intervals</SectionLabel>
      <form onSubmit={submit} className="flex flex-col gap-2">
        <div className="grid grid-cols-3 gap-2">
          {fields.map(({ id, label, value, set }) => (
            <div key={id} className="flex flex-col gap-1">
              <label htmlFor={id} className="text-muted-foreground text-xs">
                {label}
              </label>
              <input
                id={id}
                value={value}
                onChange={(e) => set(e.target.value)}
                inputMode="decimal"
                placeholder="s"
                className={inputCls}
                required
              />
            </div>
          ))}
        </div>
        <p className="text-[0.65rem] text-muted-foreground/60">
          1 s minimum. Max 300 s for services / now playing, 6 h for weather.
        </p>
        <FieldProblem id="settings-iv-problem" text={ivProblem} />
        <div className="flex justify-end">
          <SaveButton dirty={ivDirty} valid={ivValid} pending={pending} />
        </div>
      </form>
    </div>
  );
}

/** Shortcuts display preferences — saved to config.json (localStorage is only the cache). */
function ShortcutsSection({
  onPatch,
}: {
  onPatch: (patch: Parameters<typeof patchConfig>[0]) => void;
}) {
  const showLabels = useUiStore((s) => s.showShortcutLabels);
  const setShowLabels = useUiStore((s) => s.setShowShortcutLabels);

  return (
    <div>
      <SectionLabel>Shortcuts</SectionLabel>
      <ToggleRow
        label="Show icon labels"
        checked={showLabels}
        onToggle={() => {
          setShowLabels(!showLabels);
          onPatch({ showShortcutLabels: !showLabels });
        }}
      />
    </div>
  );
}

/** Visual effects — saved to config.json (localStorage is only the cache). */
function EffectsSection({
  onPatch,
}: {
  onPatch: (patch: Parameters<typeof patchConfig>[0]) => void;
}) {
  const showSweep = useUiStore((s) => s.showClockSweep);
  const setSweep = useUiStore((s) => s.setShowClockSweep);

  return (
    <div>
      <SectionLabel>Effects</SectionLabel>
      <ToggleRow
        label="Clock sweep"
        checked={showSweep}
        onToggle={() => {
          setSweep(!showSweep);
          onPatch({ showClockSweep: !showSweep });
        }}
      />
      <p className="mt-1.5 px-1 text-[0.65rem] text-muted-foreground/50">
        Ambient rotating glow and hour markers around the clock card.
      </p>
    </div>
  );
}

/** The "Check for updates" switch (`settings.updateCheck`, absent means on). Saved through PATCH. */
function UpdateCheckSection({
  configData,
  onPatch,
}: {
  configData: PortyxConfig | undefined;
  onPatch: (patch: Parameters<typeof patchConfig>[0]) => void;
}) {
  const enabled = configData?.settings.updateCheck !== false;
  return (
    <div>
      <SectionLabel>Updates</SectionLabel>
      <ToggleRow
        label="Check for updates"
        checked={enabled}
        onToggle={() => onPatch({ updateCheck: !enabled })}
      />
      <p className="mt-1.5 px-1 text-[0.65rem] text-muted-foreground/50">
        Once a day, portyx asks GitHub if a new version is out.
      </p>
    </div>
  );
}

/** Collapsible wrapper around Intervals + AI backend — low-traffic settings. */
function AdvancedSection({
  configData,
  onPatch,
  pending,
}: {
  configData: PortyxConfig | undefined;
  onPatch: (patch: Parameters<typeof patchConfig>[0]) => void;
  pending: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={`flex w-full items-center justify-between rounded-md py-0.5 ${focusRing}`}
      >
        <p className="font-medium text-[0.6rem] uppercase tracking-[0.18em] text-muted-foreground/80">
          Advanced
        </p>
        <ChevronDown
          aria-hidden
          className={`size-3.5 text-muted-foreground/50 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div className="mt-4 flex flex-col gap-6">
          <IntervalsSection configData={configData} onPatch={onPatch} pending={pending} />
          <div className="border-t border-border" />
          <AiBackendSection configData={configData} onPatch={onPatch} pending={pending} />
          <div className="border-t border-border" />
          <UpdateCheckSection configData={configData} onPatch={onPatch} />
        </div>
      )}
    </div>
  );
}

const ACCENT_PRESETS: Array<AccentColor & { label: string; swatch: string }> = [
  {
    label: "Cyan",
    accent: "oklch(0.8 0.12 192)",
    fg: "oklch(0.18 0.03 210)",
    swatch: "oklch(0.8 0.12 192)",
  },
  {
    label: "Blue",
    accent: "oklch(0.58 0.22 264)",
    fg: "oklch(0.96 0.004 265)",
    swatch: "oklch(0.58 0.22 264)",
  },
  {
    label: "Violet",
    accent: "oklch(0.62 0.22 295)",
    fg: "oklch(0.96 0.004 265)",
    swatch: "oklch(0.62 0.22 295)",
  },
  {
    label: "Rose",
    accent: "oklch(0.64 0.2 10)",
    fg: "oklch(0.96 0.004 265)",
    swatch: "oklch(0.64 0.2 10)",
  },
  {
    label: "Amber",
    accent: "oklch(0.76 0.16 72)",
    fg: "oklch(0.18 0.03 210)",
    swatch: "oklch(0.76 0.16 72)",
  },
  {
    label: "Emerald",
    accent: "oklch(0.72 0.18 155)",
    fg: "oklch(0.18 0.03 210)",
    swatch: "oklch(0.72 0.18 155)",
  },
];

/** Accent colour picker — presets + default monochrome option. Saved to config.json. */
function AccentColorSection({
  onPatch,
}: {
  onPatch: (patch: Parameters<typeof patchConfig>[0]) => void;
}) {
  const accentColor = useUiStore((s) => s.accentColor);
  const setAccentColor = useUiStore((s) => s.setAccentColor);

  return (
    <div>
      <SectionLabel>Accent Colour</SectionLabel>
      <div className="flex flex-wrap items-center gap-2">
        {/* Default monochrome swatch */}
        <button
          type="button"
          onClick={() => {
            setAccentColor(null);
            onPatch({ accentColor: null });
          }}
          aria-label="Default monochrome accent"
          aria-pressed={accentColor === null}
          className={`relative size-7 rounded-full border-2 transition-[border-color,box-shadow] ${focusRing} ${
            accentColor === null
              ? "border-foreground/60 ring-2 ring-foreground/30"
              : "border-foreground/20 hover:border-foreground/40"
          }`}
          style={{ background: "linear-gradient(135deg, oklch(0.9 0 0) 50%, oklch(0.25 0 0) 50%)" }}
          title="Default"
        >
          {accentColor === null && (
            <Check className="absolute inset-0 m-auto size-3.5 text-foreground/80" aria-hidden />
          )}
        </button>

        {ACCENT_PRESETS.map((preset) => {
          const isSelected = accentColor?.accent === preset.accent;
          return (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                const next = { accent: preset.accent, fg: preset.fg };
                setAccentColor(next);
                onPatch({ accentColor: next });
              }}
              aria-label={`${preset.label} accent`}
              aria-pressed={isSelected}
              title={preset.label}
              className={`relative size-7 rounded-full border-2 transition-[border-color,box-shadow] ${focusRing} ${
                isSelected
                  ? "border-white/70 ring-2 ring-white/25"
                  : "border-transparent hover:border-white/30"
              }`}
              style={{ background: preset.swatch }}
            >
              {isSelected && (
                <Check
                  aria-hidden
                  className="absolute inset-0 m-auto size-3.5"
                  style={{ color: preset.fg }}
                />
              )}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-[0.65rem] text-muted-foreground/50">
        Default is monochrome (white in dark mode, black in light mode).
      </p>
    </div>
  );
}

/**
 * Glass overlay panel for all user-configurable settings: background, weather
 * location, refresh intervals, and the AI backend. All sections persist via
 * PATCH /api/config and propagate to every open tab over SSE (DESIGN.md §8).
 * Services and shortcuts are managed directly in their tiles.
 */
export function SettingsDialog({
  onClose,
  section,
}: {
  onClose: () => void;
  /** Open scrolled to this section. Only "widgets" is known. */
  section?: string;
}) {
  useEffect(() => {
    if (section === "widgets") scrollToWidgetsSection();
  }, [section]);
  const config = useQuery({ queryKey: ["config"], queryFn: fetchConfig });
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: patchConfig,
    onSuccess: (newConfig, patch) => {
      queryClient.setQueryData<PortyxConfig>(["config"], newConfig);
      // A new folder makes the cached image list stale.
      if (patch.wallpapersDir !== undefined) {
        void queryClient.invalidateQueries({ queryKey: ["wallpapers"] });
      }
    },
  });

  const titleId = useId();

  return (
    <ModalDialog
      titleId={titleId}
      onClose={onClose}
      className="flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl"
    >
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-border px-6 py-4">
        <h2 id={titleId} className="font-medium text-sm tracking-wide text-foreground">
          Settings
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close settings"
          className={`grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:text-foreground ${focusRing}`}
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>

      {/* Scrollable body */}
      <div className="flex flex-col gap-6 overflow-y-auto px-6 py-5">
        <SettingsLayoutSection configData={config.data} onPatch={mutation.mutate} />

        <div className="border-t border-border" />

        <DisplayNameSection
          configData={config.data}
          onPatch={mutation.mutate}
          pending={mutation.isPending}
        />

        <div className="border-t border-border" />

        <BackgroundSection
          configData={config.data}
          onPatch={mutation.mutate}
          pending={mutation.isPending}
        />

        <div className="border-t border-border" />

        <OverlaySection configData={config.data} onPatch={mutation.mutate} />

        <div className="border-t border-border" />

        <SettingsLocationSection configData={config.data} />

        <div className="border-t border-border" />

        <AdvancedSection
          configData={config.data}
          onPatch={mutation.mutate}
          pending={mutation.isPending}
        />

        <div className="border-t border-border" />

        <ShortcutsSection onPatch={mutation.mutate} />

        <div className="border-t border-border" />

        <SettingsSearchSection />

        <div className="border-t border-border" />

        <KeyboardSection />

        <div className="border-t border-border" />

        <EffectsSection onPatch={mutation.mutate} />

        <div className="border-t border-border" />

        <AccentColorSection onPatch={mutation.mutate} />

        <div className="border-t border-border" />

        <SettingsWidgetsSection />

        <div className="border-t border-border" />

        <SettingsBackupSection configData={config.data} />

        {mutation.isError && (
          <p role="alert" className="text-destructive text-sm">
            {mutation.error instanceof Error
              ? mutation.error.message
              : "Save failed. Check the daemon is running."}
          </p>
        )}

        <p className="pb-1 text-[0.65rem] text-muted-foreground/50">
          Services and shortcuts are managed directly in their tiles.
        </p>
      </div>
    </ModalDialog>
  );
}
