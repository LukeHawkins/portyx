import {
  type BackgroundMode,
  DEFAULT_BACKGROUND,
  GRADIENT_PRESETS,
  type PortyxConfig,
  type WallpaperDirError,
} from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { chooseFolder, fetchWallpapers, type patchConfig, wallpaperUrl } from "@web/lib/api";
import { GRADIENT_CSS, GRADIENT_LABELS, SOLID_COLORS } from "@web/lib/backgrounds";
import { Check } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";

type Patch = Parameters<typeof patchConfig>[0];

const MODES: Array<{ mode: BackgroundMode; label: string }> = [
  { mode: "gradient", label: "Gradient" },
  { mode: "color", label: "Colour" },
  { mode: "image", label: "Image" },
];

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50";

const inputCls =
  "w-full rounded-lg border border-border bg-foreground/[0.04] px-2.5 py-1.5 text-foreground text-sm placeholder:text-muted-foreground focus-visible:border-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30";

const DIR_ERROR_TEXT: Record<WallpaperDirError, string> = {
  not_found: "This folder does not exist. Choose another folder.",
  not_a_directory: "This path is a file, not a folder. Choose a folder.",
  unreadable: "portyx cannot read this folder. Check its permissions or choose another folder.",
};

/** The empty-state instruction for the image list, or null when there are images to show. */
export function imageEmptyState(
  dir: string | null,
  error: WallpaperDirError | null,
  count: number,
): string | null {
  if (!dir) return "Choose a folder with your own images.";
  if (error) return DIR_ERROR_TEXT[error];
  if (count === 0)
    return "This folder has no images. Add JPG, PNG or WebP files, or choose another folder.";
  return null;
}

function swatchCls(selected: boolean): string {
  return `relative size-9 rounded-lg border-2 transition-[border-color,box-shadow] ${focusRing} ${
    selected
      ? "border-foreground/70 ring-2 ring-foreground/25"
      : "border-border hover:border-foreground/40"
  }`;
}

/** Folder row: current path, editable path field, native "Choose…" button. */
function FolderRow({
  savedDir,
  effectiveDir,
  onPatch,
}: {
  /** `settings.wallpapersDir`: what the user saved. Null = the default folder. */
  savedDir: string | null;
  /** The folder the daemon lists (saved folder, else the default folder). */
  effectiveDir: string | null;
  onPatch: (patch: Patch) => void;
}) {
  const [text, setText] = useState(savedDir ?? "");
  const [error, setError] = useState<string | null>(null);

  /** Save a folder. Only a different folder clears the selected image. */
  function save(next: string | null) {
    if (next === savedDir) return;
    setError(null);
    onPatch(
      next === effectiveDir ? { wallpapersDir: next } : { wallpapersDir: next, wallpaper: null },
    );
  }

  const choose = useMutation({
    mutationFn: chooseFolder,
    onSuccess: ({ path }) => {
      if (path === null) return; // cancelled: do nothing
      setText(path);
      save(path);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not open the folder dialog."),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    save(text.trim() || null);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-1.5">
      <label htmlFor="settings-wallpapers-dir" className="text-muted-foreground text-xs">
        Image folder (leave empty to use the default folder)
      </label>
      <div className="flex gap-2">
        <input
          id="settings-wallpapers-dir"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={effectiveDir ?? "/Users/you/Pictures/Wallpapers"}
          spellCheck={false}
          className={inputCls}
        />
        <button
          type="button"
          onClick={() => choose.mutate()}
          disabled={choose.isPending}
          className={`shrink-0 rounded-lg border border-border bg-foreground/[0.06] px-3 py-1.5 font-medium text-foreground text-sm transition-colors hover:bg-foreground/10 disabled:opacity-40 ${focusRing}`}
        >
          Choose…
        </button>
      </div>
      <p className="text-[0.65rem] text-muted-foreground/60">Press Enter to save the path.</p>
      {error && (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      )}
    </form>
  );
}

/** Custom colour: preview live while dragging, save once after the drag settles. */
function CustomColor({ color, onPatch }: { color: string; onPatch: (patch: Patch) => void }) {
  const queryClient = useQueryClient();
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onPatchRef = useRef(onPatch);
  onPatchRef.current = onPatch;

  function flush() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (pending.current === null) return;
    const value = pending.current;
    pending.current = null;
    onPatchRef.current({ background: { color: value } });
  }

  // Save a pending colour when the dialog closes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: flush only touches refs
  useEffect(() => flush, []);

  function change(value: string) {
    pending.current = value;
    // Live preview: local cache only, no request.
    queryClient.setQueryData<PortyxConfig>(["config"], (c) =>
      c
        ? {
            ...c,
            settings: { ...c.settings, background: { ...c.settings.background, color: value } },
          }
        : c,
    );
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 300);
  }

  return (
    <label className="ml-1 flex items-center gap-2 text-muted-foreground text-xs">
      Custom
      <input
        type="color"
        value={color}
        onChange={(e) => change(e.target.value)}
        onBlur={flush}
        aria-label="Custom background colour"
        className={`h-9 w-9 cursor-pointer rounded-lg border border-border bg-transparent p-0.5 ${focusRing}`}
      />
    </label>
  );
}

function ImagePicker({
  configData,
  onPatch,
  pending,
}: {
  configData: PortyxConfig | undefined;
  onPatch: (patch: Patch) => void;
  pending: boolean;
}) {
  const list = useQuery({ queryKey: ["wallpapers"], queryFn: fetchWallpapers });
  const selected = configData?.settings.wallpaper ?? null;
  const savedDir = configData?.settings.wallpapersDir ?? null;
  const dir = list.data?.dir ?? savedDir;
  const items = list.data?.wallpapers ?? [];
  const empty = list.isLoading
    ? null
    : imageEmptyState(dir, list.data?.error ?? null, items.length);

  return (
    <div className="flex flex-col gap-3">
      {/* key: remount so the text field follows a folder change from another tab */}
      <FolderRow key={savedDir ?? ""} savedDir={savedDir} effectiveDir={dir} onPatch={onPatch} />
      {list.isLoading && <p className="text-muted-foreground/70 text-sm">Loading…</p>}
      {empty && <p className="text-muted-foreground/70 text-sm">{empty}</p>}
      {!empty && items.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {items.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() =>
                !pending && onPatch({ wallpaper: name, background: { mode: "image" } })
              }
              onMouseEnter={() => {
                const i = new Image();
                i.src = wallpaperUrl(name);
              }}
              className={`relative aspect-video w-full cursor-pointer overflow-hidden rounded-lg border-2 transition-[border-color,opacity] hover:opacity-90 ${focusRing} ${
                selected === name ? "border-accent" : "border-border hover:border-foreground/30"
              }`}
              aria-label={`Select wallpaper: ${name}`}
              aria-pressed={selected === name}
            >
              <img
                src={wallpaperUrl(name)}
                alt=""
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

/** Background picker: gradient preset, solid colour, or a folder of the user's images. Saves on every choice. */
export function BackgroundSection({
  configData,
  onPatch,
  pending,
}: {
  configData: PortyxConfig | undefined;
  onPatch: (patch: Patch) => void;
  pending: boolean;
}) {
  const bg = configData?.settings.background ?? DEFAULT_BACKGROUND;

  return (
    <div>
      <p className="mb-3 font-medium text-[0.6rem] uppercase tracking-[0.18em] text-muted-foreground/80">
        Background
      </p>
      <div className="flex flex-col gap-4">
        <fieldset
          aria-label="Background type"
          className="m-0 grid min-w-0 grid-cols-3 gap-1 rounded-lg border border-border bg-foreground/[0.04] p-1"
        >
          {MODES.map(({ mode, label }) => (
            <button
              key={mode}
              type="button"
              aria-pressed={bg.mode === mode}
              onClick={() => bg.mode !== mode && onPatch({ background: { mode } })}
              className={`rounded-md px-2 py-1 text-sm transition-colors ${focusRing} ${
                bg.mode === mode
                  ? "bg-foreground/15 text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </fieldset>

        {bg.mode === "gradient" && (
          <div className="flex flex-wrap gap-2">
            {GRADIENT_PRESETS.map((id) => (
              <button
                key={id}
                type="button"
                aria-label={`${GRADIENT_LABELS[id]} gradient`}
                aria-pressed={bg.gradient === id}
                title={GRADIENT_LABELS[id]}
                onClick={() => onPatch({ background: { gradient: id } })}
                className={`${swatchCls(bg.gradient === id)} h-12 w-[4.5rem]`}
                style={{ background: GRADIENT_CSS[id] }}
              >
                {bg.gradient === id && (
                  <Check
                    aria-hidden
                    className="absolute inset-0 m-auto size-3.5 text-foreground/80"
                  />
                )}
              </button>
            ))}
          </div>
        )}

        {bg.mode === "color" && (
          <div className="flex flex-wrap items-center gap-2">
            {SOLID_COLORS.map(({ label, value }) => {
              const on = bg.color.toLowerCase() === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-label={`${label} colour`}
                  aria-pressed={on}
                  title={label}
                  onClick={() => onPatch({ background: { color: value } })}
                  className={swatchCls(on)}
                  style={{ background: value }}
                >
                  {on && (
                    <Check
                      aria-hidden
                      className="absolute inset-0 m-auto size-3.5 text-foreground/80"
                    />
                  )}
                </button>
              );
            })}
            <CustomColor color={bg.color} onPatch={onPatch} />
          </div>
        )}

        {bg.mode === "image" && (
          <ImagePicker configData={configData} onPatch={onPatch} pending={pending} />
        )}
      </div>
    </div>
  );
}
