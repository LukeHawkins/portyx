import type { NowPlayingState, NowPlayingTrack } from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GlassCard, TileHeader } from "@web/components/ui/glass-card";
import { focusRing } from "@web/components/ui/settings-primitives";
import { controlNowPlaying, fetchNowPlaying } from "@web/lib/api";
import { useTabIndex } from "@web/lib/use-tab-index";
import { cn } from "@web/lib/utils";
import { Music, Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { type CSSProperties, useEffect, useState } from "react";

/**
 * The Now Playing tile (centre, top-right; DESIGN.md §8): cover artwork, the
 * track title (display serif) + artist, a thin progress bar with elapsed/total
 * timestamps, and prev · play/pause · next transport controls (accent on play).
 * Track + play state are pushed live over SSE; the progress bar is interpolated
 * locally between pushes so it advances smoothly without busy polling. Content
 * cross-fades on track change (DESIGN.md §6).
 */
export function NowPlayingTile({
  style,
  className,
}: {
  style?: CSSProperties;
  className?: string;
}) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["nowplaying"], queryFn: fetchNowPlaying });
  const track = query.data?.track ?? null;
  // The daemon says `available: false` when the media-control helper is missing.
  const unavailable = !track && query.data?.available === false;

  // Toggling play/pause optimistically flips the cached state so the button
  // responds instantly; the daemon's SSE push reconciles the truth right after.
  const control = useMutation({
    mutationFn: controlNowPlaying,
    onMutate: (command) => {
      if ((command === "play" || command === "pause" || command === "togglePlayPause") && track) {
        queryClient.setQueryData<NowPlayingState>(["nowplaying"], {
          track: { ...track, playing: command === "play" ? true : !track.playing },
        });
      }
    },
  });

  return (
    <GlassCard className={cn("flex flex-col gap-5 p-6", className)} style={style}>
      <TileHeader label="Now Playing" icon={<Music className="size-3.5" />} />
      {track ? (
        <Track track={track} busy={control.isPending} onControl={(c) => control.mutate(c)} />
      ) : unavailable ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
          <p className="text-muted-foreground text-sm">
            Install media-control to see what is playing
          </p>
          <code className="select-all rounded-md bg-foreground/[0.06] px-2 py-1 font-mono text-foreground text-xs">
            brew install media-control
          </code>
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center">
          <span className="font-medium text-[0.7rem] text-muted-foreground uppercase tracking-[0.2em]">
            Nothing Playing
          </span>
        </div>
      )}
    </GlassCard>
  );
}

interface TrackProps {
  track: NowPlayingTrack;
  busy: boolean;
  onControl: (command: "previous" | "togglePlayPause" | "next") => void;
}

function Track({ track, busy, onControl }: TrackProps) {
  const tabIndex = useTabIndex("now-playing");
  return (
    <div className="flex flex-col gap-4">
      {/* Keyed by track identity so a new track cross-fades in. The transport buttons stay outside
          it, so a press never remounts the focused button. */}
      <div
        key={`${track.title}-${track.artist ?? ""}`}
        className="np-fade np-track flex flex-col gap-4"
      >
        <div className="flex items-center gap-4">
          <Artwork track={track} />
          <div className="np-meta flex min-w-0 flex-col gap-0.5">
            <p
              className="truncate font-display text-foreground text-xl leading-tight"
              title={track.title}
            >
              {track.title}
            </p>
            {track.artist && (
              <p className="truncate text-muted-foreground text-sm" title={track.artist}>
                {track.artist}
              </p>
            )}
          </div>
        </div>

        <Progress track={track} />
      </div>

      <div className="flex items-center justify-center gap-2">
        <TransportButton label="Previous" onClick={() => onControl("previous")} disabled={busy}>
          <SkipBack className="size-4" />
        </TransportButton>
        <button
          type="button"
          tabIndex={tabIndex}
          onClick={() => {
            if (!busy) onControl("togglePlayPause");
          }}
          aria-disabled={busy}
          aria-label={track.playing ? "Pause" : "Play"}
          className={`grid size-11 place-items-center rounded-full bg-accent text-accent-foreground transition-all hover:brightness-110 ${focusRing} aria-disabled:opacity-50`}
        >
          {track.playing ? <Pause className="size-5" /> : <Play className="size-5" />}
        </button>
        <TransportButton label="Next" onClick={() => onControl("next")} disabled={busy}>
          <SkipForward className="size-4" />
        </TransportButton>
      </div>
    </div>
  );
}

/**
 * The progress bar + timestamps. It owns the 1 Hz tick, so only this small child
 * re-renders each second: the rest of the tile (artwork, title, controls) stays put.
 */
function Progress({ track }: { track: NowPlayingTrack }) {
  const elapsed = useInterpolatedElapsed(track);
  const total = track.duration;
  const progress = total && total > 0 ? Math.min(elapsed / total, 1) : 0;

  return (
    <div className="np-progress flex flex-col gap-1.5">
      <div className="h-1 overflow-hidden rounded-full bg-foreground/[0.08]">
        <div
          data-testid="np-progress-bar"
          className="h-full origin-left rounded-full bg-accent transition-transform duration-1000 ease-linear will-change-transform"
          style={{ transform: `scaleX(${progress})` }}
        />
      </div>
      {total && total > 0 && (
        <div className="flex justify-between font-mono text-[0.65rem] text-muted-foreground/70 tabular-nums">
          <span>{formatTime(elapsed)}</span>
          <span>{formatTime(total)}</span>
        </div>
      )}
    </div>
  );
}

/** Cover art, or a music-glyph placeholder tile when the track has no artwork. */
function Artwork({ track }: { track: NowPlayingTrack }) {
  const [failed, setFailed] = useState(false);
  if (track.artworkUrl && !failed) {
    return (
      <img
        src={track.artworkUrl}
        alt=""
        onError={() => setFailed(true)}
        className="size-14 shrink-0 rounded-lg object-cover shadow-[0_4px_12px_-4px_oklch(0_0_0/0.5)]"
      />
    );
  }
  return (
    <div className="grid size-14 shrink-0 place-items-center rounded-lg bg-foreground/[0.06] text-muted-foreground/60">
      <Music className="size-5" />
    </div>
  );
}

/** A muted, round secondary transport control (prev / next). */
function TransportButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled: boolean;
  children: React.ReactNode;
}) {
  const tabIndex = useTabIndex("now-playing");
  return (
    <button
      type="button"
      tabIndex={tabIndex}
      onClick={() => {
        if (!disabled) onClick();
      }}
      aria-disabled={disabled}
      aria-label={label}
      className={`grid size-9 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground ${focusRing} aria-disabled:opacity-50`}
    >
      {children}
    </button>
  );
}

/**
 * The current playback position in seconds, interpolated forward while playing so
 * the bar advances smoothly between the daemon's (event-driven) SSE pushes. The
 * anchor is the daemon's *measurement* moment: `track.elapsedAt` (epoch ms, from
 * `media-control`'s timestamp) when known, so the bar is correct regardless of
 * SSE/render delay — not "elapsed as of when the frame rendered". A genuine new
 * push (fresh position or a track change) re-baselines; a bare optimistic
 * play-state toggle freezes/resumes at the live position so the bar never jumps
 * or rewinds before the real push lands.
 */
function useInterpolatedElapsed(track: NowPlayingTrack): number {
  const base = track.elapsed ?? 0;
  // Re-baseline on a new authoritative push: identity, position, *or* its sample
  // time. Play state is deliberately *not* in this key — the optimistic toggle
  // flips `playing` with no new anchor, so we handle that case by freeze/resume
  // below rather than re-baselining from a possibly-stale position.
  const pushKey = `${track.title}|${track.artist ?? ""}|${base}|${track.elapsedAt ?? ""}`;
  const [anchor, setAnchor] = useState(() => ({
    pushKey,
    base,
    at: track.elapsedAt ?? Date.now(),
    playing: track.playing,
  }));
  const [, setTick] = useState(0);

  // "Adjust state when a prop changes" (React-recommended; no extra effect).
  const current = anchor.playing ? anchor.base + (Date.now() - anchor.at) / 1000 : anchor.base;
  if (anchor.pushKey !== pushKey) {
    // Snap to the daemon's authoritative position, anchored at its sample time.
    setAnchor({ pushKey, base, at: track.elapsedAt ?? Date.now(), playing: track.playing });
  } else if (anchor.playing !== track.playing) {
    // Play toggled without a new push (optimistic / pure resume): carry the live
    // position forward from now so the bar neither jumps nor rewinds.
    setAnchor({ pushKey, base: current, at: Date.now(), playing: track.playing });
  }

  // While playing, re-render once a second — the displayed `m:ss` only changes at
  // 1 Hz, and the bar's 1s linear scaleX transition keeps it gliding smoothly
  // between updates, so this is the hottest idle render path at half the old cost.
  // Paused: no interval at all (the bar is frozen), so a parked tab is fully idle.
  useEffect(() => {
    if (!track.playing) return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [track.playing]);

  const elapsed = anchor.playing ? anchor.base + (Date.now() - anchor.at) / 1000 : anchor.base;
  // Clamp: a slightly-future `elapsedAt` (clock skew) must never read negative,
  // and the bar must never overrun a known duration.
  const clamped = Math.max(0, elapsed);
  return track.duration ? Math.min(clamped, track.duration) : clamped;
}

/** Format seconds as `m:ss` (or `h:mm:ss` past an hour). */
function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const s = total % 60;
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  const pad = (n: number) => n.toString().padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
