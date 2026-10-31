import type { AccentColor, PortyxConfig } from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SettingsBackupSection } from "@web/components/settings-backup-section";
import { detectLocation, fetchConfig, fetchWallpapers, patchConfig, wallpaperUrl } from "@web/lib/api";
import { useUiStore } from "@web/store/ui";
import { Check, ChevronDown, X } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";

/** Input field styled consistently with the rest of the dashboard. */
const inputCls =
  "w-full rounded-lg border border-border bg-foreground/[0.04] px-2.5 py-1.5 text-foreground text-sm placeholder:text-muted-foreground focus-visible:border-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30";

/** Small section header — matches the tile TileHeader label style. */
function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-3 font-medium text-[0.6rem] uppercase tracking-[0.18em] text-muted-foreground/80">
      {children}
    </p>
  );
}

/** The primary save button used across settings sections. */
function SaveButton({ pending }: { pending?: boolean }) {
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-lg bg-accent/90 px-3 py-1.5 font-medium text-accent-foreground text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-40"
    >
      {pending ? "Saving…" : "Save"}
    </button>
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

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    onPatch({ displayName: name.trim() });
  }

  return (
    <div>
      <SectionLabel>Your Name</SectionLabel>
      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Luke"
          aria-label="Display name"
          className={inputCls}
        />
        <div className="flex justify-end">
          <SaveButton pending={pending} />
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
        className="w-full cursor-pointer accent-accent"
      />
      <p className="mt-1.5 text-[0.65rem] text-muted-foreground/50">
        0% = transparent · 100% = default · 200% = double
      </p>
    </div>
  );
}

/** Wallpaper picker — click-to-select thumbnails. Saves immediately on selection. */
function WallpaperSection({
  configData,
  onPatch,
  pending,
}: {
  configData: PortyxConfig | undefined;
  onPatch: (patch: Parameters<typeof patchConfig>[0]) => void;
  pending: boolean;
}) {
  const wallpapers = useQuery({ queryKey: ["wallpapers"], queryFn: fetchWallpapers });
  const selected = configData?.settings.wallpaper ?? null;
  const items = wallpapers.data?.wallpapers ?? [];

  const thumbCls =
    "relative aspect-video w-full cursor-pointer overflow-hidden rounded-lg border-2 transition-[border-color,opacity] hover:opacity-90";

  return (
    <div>
      <SectionLabel>Wallpaper</SectionLabel>
      {items.length === 0 ? (
        <p className="text-muted-foreground/70 text-sm">
          {wallpapers.isLoading
            ? "Loading…"
            : "No wallpapers available — set WALLPAPERS_DIR in the daemon environment."}
        </p>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => !pending && onPatch({ wallpaper: null })}
            className={`${thumbCls} ${selected === null ? "border-accent" : "border-border hover:border-foreground/30"}`}
            aria-label="No wallpaper (gradient only)"
            aria-pressed={selected === null}
          >
            <div className="wallpaper-base h-full w-full" />
            <span className="absolute inset-0 flex items-center justify-center text-foreground/60 text-xs">
              None
            </span>
          </button>
          {items.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => !pending && onPatch({ wallpaper: name })}
              onMouseEnter={() => { const i = new Image(); i.src = wallpaperUrl(name); }}
              className={`${thumbCls} ${selected === name ? "border-accent" : "border-border hover:border-foreground/30"}`}
              aria-label={`Select wallpaper: ${name}`}
              aria-pressed={selected === name}
            >
              <img
                src={wallpaperUrl(name)}
                alt={name}
                className="h-full w-full object-cover"
                loading="lazy"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Location section. A toggle picks auto (IP-based) vs manual (label + coords).
 * `SettingsDialog` is conditionally rendered so this mounts fresh on open —
 * useState initialises directly from the current config, no useEffect needed.
 */
function LocationSection({
  configData,
  onPatch,
  pending,
}: {
  configData: PortyxConfig | undefined;
  onPatch: (patch: Parameters<typeof patchConfig>[0]) => void;
  pending: boolean;
}) {
  const queryClient = useQueryClient();
  const loc = configData?.settings.location;
  const [isAuto, setIsAuto] = useState(loc?.auto ?? false);
  const [label, setLabel] = useState(loc?.label ?? "");
  const [lat, setLat] = useState(loc ? String(loc.lat) : "");
  const [lon, setLon] = useState(loc ? String(loc.lon) : "");

  const detectMutation = useMutation({
    mutationFn: detectLocation,
    onSuccess: (newConfig) => {
      queryClient.setQueryData<PortyxConfig>(["config"], newConfig);
      const newLoc = newConfig.settings.location;
      setLabel(newLoc.label);
      setLat(String(newLoc.lat));
      setLon(String(newLoc.lon));
    },
    onError: () => setIsAuto(false),
  });

  function handleAutoToggle() {
    const next = !isAuto;
    setIsAuto(next);
    if (next) {
      detectMutation.mutate();
    } else {
      onPatch({ location: { auto: false } });
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const latNum = Number(lat);
    const lonNum = Number(lon);
    if (!Number.isFinite(latNum) || !Number.isFinite(lonNum) || !label.trim()) return;
    onPatch({ location: { label: label.trim(), lat: latNum, lon: lonNum } });
  }

  return (
    <div>
      <SectionLabel>Weather Location</SectionLabel>
      <div className="flex flex-col gap-3">
        <ToggleRow label="Auto-detect from IP" checked={isAuto} onToggle={handleAutoToggle} />
        {isAuto ? (
          <p className="px-1 text-[0.65rem] text-muted-foreground/60">
            {detectMutation.isPending
              ? "Detecting…"
              : detectMutation.isError
              ? "Detection failed — check your connection."
              : loc
              ? loc.label
              : "Detecting…"}
          </p>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="settings-location-label" className="text-muted-foreground text-xs">
                Label
              </label>
              <input
                id="settings-location-label"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. London"
                className={inputCls}
                required
              />
            </div>
            <div className="flex gap-2">
              <div className="flex flex-1 flex-col gap-1">
                <label htmlFor="settings-location-lat" className="text-muted-foreground text-xs">
                  Latitude
                </label>
                <input
                  id="settings-location-lat"
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                  placeholder="51.5074"
                  inputMode="decimal"
                  className={inputCls}
                  required
                />
              </div>
              <div className="flex flex-1 flex-col gap-1">
                <label htmlFor="settings-location-lon" className="text-muted-foreground text-xs">
                  Longitude
                </label>
                <input
                  id="settings-location-lon"
                  value={lon}
                  onChange={(e) => setLon(e.target.value)}
                  placeholder="-0.1278"
                  inputMode="decimal"
                  className={inputCls}
                  required
                />
              </div>
            </div>
            <div className="flex justify-end pt-1">
              <SaveButton pending={pending} />
            </div>
          </form>
        )}
      </div>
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

  function submit(e: FormEvent) {
    e.preventDefault();
    const svcMs = Number(services) * 1000;
    const npMs = Number(nowPlaying) * 1000;
    const wxMs = Number(weather) * 1000;
    // Mirror the daemon's bounds (config-validation.ts) so a bad value is caught
    // here rather than bouncing off a 400: 1s floor for all, 5min ceiling for the
    // hot loops, 6h for weather.
    const inRange = (ms: number, max: number) => Number.isFinite(ms) && ms >= 1000 && ms <= max;
    if (!inRange(svcMs, 300_000) || !inRange(npMs, 300_000) || !inRange(wxMs, 21_600_000)) return;
    onPatch({ intervals: { services: svcMs, nowPlaying: npMs, weather: wxMs } });
  }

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
        <div className="flex justify-end">
          <SaveButton pending={pending} />
        </div>
      </form>
    </div>
  );
}

/** Gateway base URL form. */
function GatewaySection({
  configData,
  onPatch,
  pending,
}: {
  configData: PortyxConfig | undefined;
  onPatch: (patch: Parameters<typeof patchConfig>[0]) => void;
  pending: boolean;
}) {
  const [baseUrl, setBaseUrl] = useState(configData?.settings.gateway.baseUrl ?? "");

  function submit(e: FormEvent) {
    e.preventDefault();
    const trimmed = baseUrl.trim();
    // Empty = use same-origin proxy (Vite dev proxy / daemon prod proxy).
    if (trimmed) {
      try {
        new URL(trimmed);
      } catch {
        return;
      }
    }
    onPatch({ gateway: { baseUrl: trimmed } });
  }

  return (
    <div>
      <SectionLabel>LLM Gateway</SectionLabel>
      <form onSubmit={submit} className="flex flex-col gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="settings-gateway-url" className="text-muted-foreground text-xs">
            Base URL
          </label>
          <input
            id="settings-gateway-url"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="Leave empty to use local gateway"
            className={inputCls}
          />
        </div>
        <div className="flex justify-end">
          <SaveButton pending={pending} />
        </div>
      </form>
    </div>
  );
}

/** A reusable toggle row used in settings sections. */
function ToggleRow({
  label,
  checked,
  onToggle,
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={checked}
      className="flex w-full items-center justify-between rounded-lg px-1 py-1 text-sm transition-colors hover:bg-foreground/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
    >
      <span className="text-foreground/80">{label}</span>
      <span
        aria-hidden
        className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
          checked ? "bg-accent/80" : "bg-foreground/20"
        }`}
      >
        <span
          style={{ left: checked ? "18px" : "2px", transition: "left 150ms ease" }}
          className="absolute top-[2px] size-4 rounded-full bg-white shadow"
        />
      </span>
    </button>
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

/** Collapsible wrapper around Intervals + Gateway — low-traffic settings. */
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
        className="flex w-full items-center justify-between rounded-md py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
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
          <GatewaySection configData={configData} onPatch={onPatch} pending={pending} />
        </div>
      )}
    </div>
  );
}

const ACCENT_PRESETS: Array<AccentColor & { label: string; swatch: string }> = [
  { label: "Cyan",    accent: "oklch(0.8 0.12 192)",  fg: "oklch(0.18 0.03 210)", swatch: "oklch(0.8 0.12 192)" },
  { label: "Blue",    accent: "oklch(0.58 0.22 264)",  fg: "oklch(0.96 0.004 265)", swatch: "oklch(0.58 0.22 264)" },
  { label: "Violet",  accent: "oklch(0.62 0.22 295)",  fg: "oklch(0.96 0.004 265)", swatch: "oklch(0.62 0.22 295)" },
  { label: "Rose",    accent: "oklch(0.64 0.2 10)",    fg: "oklch(0.96 0.004 265)", swatch: "oklch(0.64 0.2 10)" },
  { label: "Amber",   accent: "oklch(0.76 0.16 72)",   fg: "oklch(0.18 0.03 210)", swatch: "oklch(0.76 0.16 72)" },
  { label: "Emerald", accent: "oklch(0.72 0.18 155)",  fg: "oklch(0.18 0.03 210)", swatch: "oklch(0.72 0.18 155)" },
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
          className={`relative size-7 rounded-full border-2 transition-[border-color,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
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
              className={`relative size-7 rounded-full border-2 transition-[border-color,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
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
 * Glass overlay panel for all user-configurable settings: wallpaper, weather
 * location, refresh intervals, and the LLM gateway URL. All sections persist via
 * PATCH /api/config and propagate to every open tab over SSE (DESIGN.md §8).
 * Services and shortcuts are managed directly in their tiles.
 */
export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const config = useQuery({ queryKey: ["config"], queryFn: fetchConfig });
  const queryClient = useQueryClient();
  const panelRef = useRef<HTMLDivElement>(null);

  const mutation = useMutation({
    mutationFn: patchConfig,
    onSuccess: (newConfig) => {
      queryClient.setQueryData<PortyxConfig>(["config"], newConfig);
    },
  });

  // Close on Escape.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Focus the panel on mount for keyboard navigation.
  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: modal backdrop — Escape also closes the dialog
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ background: "oklch(0.05 0.01 265 / 0.7)" }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onClose()}
    >
      {/* Panel */}
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        className="glass relative flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl outline-none"
        style={{ animation: "tile-enter 250ms cubic-bezier(0.16,1,0.3,1) both" }}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-border px-6 py-4">
          <h2 className="font-medium text-sm tracking-wide text-foreground">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex flex-col gap-6 overflow-y-auto px-6 py-5">
          <DisplayNameSection
            configData={config.data}
            onPatch={mutation.mutate}
            pending={mutation.isPending}
          />

          <div className="border-t border-border" />

          <WallpaperSection
            configData={config.data}
            onPatch={mutation.mutate}
            pending={mutation.isPending}
          />

          <div className="border-t border-border" />

          <OverlaySection
            configData={config.data}
            onPatch={mutation.mutate}
          />

          <div className="border-t border-border" />

          <LocationSection
            configData={config.data}
            onPatch={mutation.mutate}
            pending={mutation.isPending}
          />

          <div className="border-t border-border" />

          <AdvancedSection
            configData={config.data}
            onPatch={mutation.mutate}
            pending={mutation.isPending}
          />

          <div className="border-t border-border" />

          <ShortcutsSection onPatch={mutation.mutate} />

          <div className="border-t border-border" />

          <EffectsSection onPatch={mutation.mutate} />

          <div className="border-t border-border" />

          <AccentColorSection onPatch={mutation.mutate} />

          <div className="border-t border-border" />

          <SettingsBackupSection configData={config.data} />

          {mutation.isError && (
            <p className="text-destructive text-sm">
              {mutation.error instanceof Error
                ? mutation.error.message
                : "Save failed — check the daemon is running."}
            </p>
          )}

          <p className="pb-1 text-[0.65rem] text-muted-foreground/50">
            Services and shortcuts are managed directly in their tiles.
          </p>
        </div>
      </div>
    </div>
  );
}
