import type { LocationSearchResult, PortyxConfig } from "@shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { canSave, SaveButton } from "@web/components/ui/save-button";
import { focusRing, inputCls, SectionLabel } from "@web/components/ui/settings-primitives";
import { ToggleRow } from "@web/components/ui/toggle-row";
import { patchConfig } from "@web/lib/api";
import {
  detectMyLocation,
  queryProblem,
  saveLocation,
  searchLocations,
} from "@web/lib/location-api";
import { MapPin, Search } from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";

function Problem({ id, text }: { id?: string; text: string | null }) {
  if (!text) return null;
  return (
    <p id={id} role="alert" className="text-[0.65rem] text-destructive">
      {text}
    </p>
  );
}

/**
 * City search: a text field, a Search button and a list of results. The user picks one result.
 * Used by Settings and by the first-run welcome card. Every problem shows inline (`role="alert"`).
 */
export function CitySearch({
  onPick,
  pending = false,
  pickError = null,
  inputLabel = "Search for a city",
}: {
  onPick: (place: LocationSearchResult) => void;
  /** The caller is saving the picked place. */
  pending?: boolean;
  /** An error from the caller's save. */
  pickError?: string | null;
  inputLabel?: string;
}) {
  const [q, setQ] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const search = useMutation({ mutationFn: searchLocations });
  const [picked, setPicked] = useState(false);
  const results = picked ? undefined : search.data;

  // A failed save shows the results again, so the user can pick another place or retry.
  useEffect(() => {
    if (pickError) setPicked(false);
  }, [pickError]);

  function submit(e: FormEvent) {
    e.preventDefault();
    const p = queryProblem(q);
    setProblem(p);
    if (p || search.isPending) return;
    setPicked(false);
    search.mutate(q);
  }

  const shown = problem ?? (search.isError ? search.error.message : null) ?? pickError;

  return (
    <div className="flex flex-col gap-2">
      <form onSubmit={submit} className="flex gap-2">
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setProblem(null);
          }}
          placeholder="e.g. Lisbon"
          aria-label={inputLabel}
          autoComplete="off"
          className={inputCls}
        />
        <button
          type="submit"
          aria-disabled={search.isPending}
          className={`flex shrink-0 items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-foreground/80 text-sm transition-colors hover:bg-foreground/[0.06] aria-disabled:opacity-40 ${focusRing}`}
        >
          <Search className="size-3.5" aria-hidden />
          {search.isPending ? "Searching…" : "Search"}
        </button>
      </form>
      <Problem text={shown} />
      {results && results.length === 0 && !search.isError && (
        <p className="text-muted-foreground/70 text-xs">
          No places found. Check the spelling or try a larger nearby city.
        </p>
      )}
      {results && results.length > 0 && (
        <ul aria-label="Search results" className="m-0 flex list-none flex-col gap-1 p-0">
          {results.map((r) => (
            <li key={`${r.label}:${r.lat}:${r.lon}`}>
              <button
                type="button"
                aria-disabled={pending}
                onClick={() => {
                  if (pending) return;
                  setPicked(true);
                  onPick(r);
                }}
                className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-foreground/80 text-sm transition-colors hover:bg-foreground/[0.06] aria-disabled:opacity-40 ${focusRing}`}
              >
                <MapPin className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                {r.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Weather location. City search is the main path. Latitude and longitude sit under "Enter
 * coordinates". The toggle keeps the location up to date from the IP address. Each save refreshes
 * the weather tile (the daemon refetches the weather when the location changes).
 * `SettingsDialog` mounts this fresh on open, so the fields start from the saved config.
 */
export function SettingsLocationSection({ configData }: { configData: PortyxConfig | undefined }) {
  const queryClient = useQueryClient();
  const loc = configData?.settings.location;
  const [isAuto, setIsAuto] = useState(loc?.auto ?? false);
  const [label, setLabel] = useState(loc?.label ?? "");
  const [lat, setLat] = useState(loc ? String(loc.lat) : "");
  const [lon, setLon] = useState(loc ? String(loc.lon) : "");
  const coordsId = useId();

  function saved(config: PortyxConfig) {
    queryClient.setQueryData<PortyxConfig>(["config"], config);
    void queryClient.invalidateQueries({ queryKey: ["weather"] });
    const l = config.settings.location;
    setLabel(l.label);
    setLat(String(l.lat));
    setLon(String(l.lon));
  }

  const pick = useMutation({
    mutationFn: saveLocation,
    onSuccess: (config) => {
      setIsAuto(false);
      saved(config);
    },
  });

  const detect = useMutation({
    mutationFn: async () => {
      const config = await detectMyLocation();
      // Make sure the choice to follow the IP address is saved.
      return config.settings.location.auto === true
        ? config
        : patchConfig({ location: { auto: true } });
    },
    onSuccess: saved,
    onError: () => setIsAuto(false),
  });

  const turnOff = useMutation({ mutationFn: () => patchConfig({ location: { auto: false } }) });

  const coords = useMutation({
    mutationFn: (value: { label: string; lat: number; lon: number }) =>
      patchConfig({ location: { ...value, auto: false } }),
    onSuccess: (config) => {
      setIsAuto(false);
      saved(config);
    },
  });

  function toggleAuto() {
    const next = !isAuto;
    setIsAuto(next);
    if (next) detect.mutate();
    else turnOff.mutate();
  }

  // Compare normalised values: trimmed label, parsed numbers ("50.12" equals "50.120").
  const latNum = lat.trim() === "" ? Number.NaN : Number(lat);
  const lonNum = lon.trim() === "" ? Number.NaN : Number(lon);
  const inRange = Math.abs(latNum) <= 90 && Math.abs(lonNum) <= 180;
  const locValid =
    Number.isFinite(latNum) && Number.isFinite(lonNum) && inRange && label.trim() !== "";
  const locDirty =
    label.trim() !== (loc?.label ?? "") || latNum !== loc?.lat || lonNum !== loc?.lon;

  let coordsProblem: string | null = null;
  if (locDirty && !locValid) {
    if (label.trim() === "") coordsProblem = "Enter a label.";
    else if (!Number.isFinite(latNum) || !Number.isFinite(lonNum))
      coordsProblem = "Latitude and longitude must be numbers.";
    else coordsProblem = "Latitude must be -90 to 90 and longitude -180 to 180.";
  }
  const coordsError = coords.isError ? coords.error.message : null;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!canSave({ dirty: locDirty, valid: locValid, pending: coords.isPending })) return;
    coords.mutate({ label: label.trim(), lat: latNum, lon: lonNum });
  }

  const autoStatus = detect.isPending
    ? "Detecting…"
    : detect.isError
      ? detect.error.message || "Detection failed. Check your connection."
      : null;

  return (
    <div>
      <SectionLabel>Weather Location</SectionLabel>
      <div className="flex flex-col gap-3">
        <p className="px-1 text-foreground/80 text-sm">
          <span className="text-muted-foreground text-xs">Current: </span>
          {loc?.label || "not set"}
        </p>

        <CitySearch
          onPick={(r) => pick.mutate(r)}
          pending={pick.isPending}
          pickError={pick.isError ? pick.error.message : null}
        />

        <details className="group rounded-lg">
          <summary
            className={`cursor-pointer list-none rounded-md px-1 py-1 text-muted-foreground text-xs hover:text-foreground ${focusRing}`}
          >
            Enter coordinates
          </summary>
          <form onSubmit={submit} className="mt-2 flex flex-col gap-2">
            <div className="flex flex-col gap-1">
              <label htmlFor={`${coordsId}-label`} className="text-muted-foreground text-xs">
                Label
              </label>
              <input
                id={`${coordsId}-label`}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. London"
                className={inputCls}
                required
              />
            </div>
            <div className="flex gap-2">
              <div className="flex flex-1 flex-col gap-1">
                <label htmlFor={`${coordsId}-lat`} className="text-muted-foreground text-xs">
                  Latitude
                </label>
                <input
                  id={`${coordsId}-lat`}
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                  placeholder="51.5074"
                  inputMode="decimal"
                  className={inputCls}
                  required
                />
              </div>
              <div className="flex flex-1 flex-col gap-1">
                <label htmlFor={`${coordsId}-lon`} className="text-muted-foreground text-xs">
                  Longitude
                </label>
                <input
                  id={`${coordsId}-lon`}
                  value={lon}
                  onChange={(e) => setLon(e.target.value)}
                  placeholder="-0.1278"
                  inputMode="decimal"
                  className={inputCls}
                  required
                />
              </div>
            </div>
            <Problem text={coordsProblem ?? coordsError} />
            <div className="flex justify-end pt-1">
              <SaveButton dirty={locDirty} valid={locValid} pending={coords.isPending} />
            </div>
          </form>
        </details>

        <ToggleRow
          label="Keep my location up to date from my IP address (sends one request at each start)"
          checked={isAuto}
          onToggle={toggleAuto}
        />
        {autoStatus && !detect.isError && (
          <p className="px-1 text-[0.65rem] text-muted-foreground/60">{autoStatus}</p>
        )}
        <Problem
          text={detect.isError ? autoStatus : turnOff.isError ? turnOff.error.message : null}
        />
      </div>
    </div>
  );
}
