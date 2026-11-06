import type { WeatherDay, WeatherResponse } from "@shared";
import { useQuery } from "@tanstack/react-query";
import { GlassCard, TileHeader } from "@web/components/ui/glass-card";
import { focusRing } from "@web/components/ui/settings-primitives";
import { fetchConfig, fetchWeather } from "@web/lib/api";
import { cn } from "@web/lib/utils";
import { Cloud, CloudDrizzle, CloudRain, CloudSnow, CloudSun, Sun, Zap } from "lucide-react";
import type { ComponentType, CSSProperties } from "react";

/** Fired by the empty state; `App` listens and opens Settings, where the location lives. */
export const OPEN_SETTINGS_EVENT = "portyx:open-settings";

/** "LISBON, LISBON DISTRICT, PORTUGAL" becomes "LISBON": the header never wraps. */
export function shortPlace(label: string): string {
  return label.split(",")[0]?.trim() || label;
}

/**
 * The Weather tile (centre, top-left; DESIGN.md §8): a big current icon + temp
 * + condition string, followed by a 7-day forecast row (day · icon · high/low).
 * Data is pushed via SSE from the daemon's WeatherService; this component reads
 * the TanStack Query cache that `useDaemonEvents` keeps live.
 */
export function WeatherTile({ style, className }: { style?: CSSProperties; className?: string }) {
  const query = useQuery({ queryKey: ["weather"], queryFn: fetchWeather });
  const config = useQuery({ queryKey: ["config"], queryFn: fetchConfig });
  // Once the config has loaded, the label decides. The cached status only counts while it loads.
  const label = config.data?.settings.location.label;
  const noLocation =
    label !== undefined
      ? label === ""
      : (query.data as { status?: string } | undefined)?.status === "no_location";
  const weather = noLocation ? null : (query.data?.weather ?? null);
  // A city was just picked: the cache still says no_location until the refetch lands.
  const cachedNoLocation =
    (query.data as { status?: string } | undefined)?.status === "no_location";
  const loading = query.isLoading || (!!label && (cachedNoLocation || query.isFetching));

  return (
    <GlassCard className={cn("flex flex-col gap-4 p-6", className)} style={style}>
      <TileHeader
        label="Weather"
        icon={<Sun className="size-3.5" />}
        trailing={
          weather?.location ? (
            <span title={weather.location}>{shortPlace(weather.location)}</span>
          ) : undefined
        }
      />
      {noLocation ? (
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT))}
          className={`self-start rounded-lg border border-border px-3 py-1.5 text-foreground/80 text-sm transition-colors hover:bg-foreground/[0.06] ${focusRing}`}
        >
          Set your city to see the weather
        </button>
      ) : weather ? (
        <>
          <CurrentConditions weather={weather} />
          <ForecastRow forecast={weather.forecast} />
        </>
      ) : (
        <p className="py-2 text-muted-foreground/70 text-sm">
          {loading ? "Loading…" : "Weather unavailable"}
        </p>
      )}
    </GlassCard>
  );
}

function CurrentConditions({ weather }: { weather: WeatherResponse }) {
  const { current } = weather;
  const Icon = conditionIcon(current.conditionCode, current.isDay);
  return (
    <div className="flex items-center gap-4">
      <Icon className="size-10 shrink-0 text-foreground/80" />
      <div>
        <div className="font-display text-4xl leading-none text-foreground lining-nums">
          {Math.round(current.temperatureC)}°
        </div>
        <div className="mt-1 text-muted-foreground text-sm">{current.condition}</div>
      </div>
    </div>
  );
}

function ForecastRow({ forecast }: { forecast: WeatherDay[] }) {
  return (
    <div className="weather-forecast flex gap-1">
      {forecast.slice(0, 7).map((day, i) => {
        const Icon = conditionIcon(day.conditionCode);
        return (
          <div key={day.date} className="flex flex-1 flex-col items-center gap-1 rounded-lg py-2">
            <span className="text-[0.6rem] font-medium uppercase tracking-wide text-muted-foreground/70">
              {dayLabel(day.date, i)}
            </span>
            <Icon className="size-4 text-foreground/70" />
            <div className="flex flex-col items-center font-mono text-[0.65rem] tabular-nums">
              <span className="text-foreground">{Math.round(day.highC)}°</span>
              <span className="text-muted-foreground/60">{Math.round(day.lowC)}°</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** WMO code → Lucide icon. `isDay` controls clear-sky icons (night = Cloud). */
function conditionIcon(code: number, isDay = true): ComponentType<{ className?: string }> {
  if (code <= 1) return isDay ? Sun : Cloud;
  if (code <= 3) return isDay ? CloudSun : Cloud;
  if (code <= 48) return Cloud; // overcast / fog
  if (code <= 57) return CloudDrizzle; // drizzle (51-57)
  if (code <= 67) return CloudRain; // rain (61-67)
  if (code <= 77) return CloudSnow; // snow / snow grains
  if (code <= 82) return CloudRain; // rain showers
  if (code <= 86) return CloudSnow; // snow showers
  return Zap; // thunderstorm (95-99)
}

/** Short label for a forecast day: "Today" for index 0, abbreviated weekday otherwise. */
function dayLabel(dateStr: string, index: number): string {
  if (index === 0) return "Today";
  // Append noon to avoid UTC-midnight timezone skew on local date parsing.
  return new Date(`${dateStr}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" });
}
