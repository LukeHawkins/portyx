import {
  ICON_SEARCH_DEFAULT_LIMIT,
  type IconSearchResponse,
  type IconSearchResult,
  type IconSet,
  parseIcon,
} from "@shared";
import { DaemonIcon } from "@web/components/ui/daemon-icon";
import { focusRing } from "@web/components/ui/settings-primitives";
import { usePickerEscape } from "@web/lib/use-picker-escape";
import { Link, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type Tab = "brands" | "icons" | "url";

export interface IconPickerValue {
  icon?: string | null;
  iconUrl?: string | null;
}

interface IconPickerProps {
  icon?: string;
  iconUrl?: string;
  onChange: (update: IconPickerValue) => void;
}

/** Search the daemon's icon catalog. Rejects on a non-2xx response. */
async function searchIcons(
  set: IconSet,
  q: string,
  signal: AbortSignal,
): Promise<IconSearchResult[]> {
  const params = new URLSearchParams({ set, q, limit: String(ICON_SEARCH_DEFAULT_LIMIT) });
  const res = await fetch(`/api/icons/search?${params}`, { signal });
  if (!res.ok) throw new Error(`Icon search failed: ${res.status}`);
  return ((await res.json()) as IconSearchResponse).results;
}

/**
 * Inline icon picker for shortcut forms. Trigger shows the active icon (SI,
 * Lucide, or URL); expands to three tabs: Brands (Simple Icons), Icons (Lucide),
 * and URL (custom image URL). Brands and Icons search through the daemon
 * (`GET /api/icons/search`) and render `/api/icons/...` SVGs: no icon catalog is
 * bundled. Selecting a brand or icon clears iconUrl; typing a URL clears icon.
 */
export function IconPicker({ icon, iconUrl, onChange }: IconPickerProps) {
  const hasValue = !!(icon || iconUrl);
  const [open, setOpen] = useState(false);
  // Default to "url" tab if the shortcut already has a URL icon, so the user sees it immediately.
  const [tab, setTab] = useState<Tab>(() => (iconUrl && !icon ? "url" : "brands"));
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<IconSearchResult[] | null>(null);
  const [failed, setFailed] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  usePickerEscape({
    open,
    listVisible: open,
    close: () => setOpen(false),
    returnFocusRef: triggerRef,
    containerRef: rootRef,
  });

  useEffect(() => {
    if (!open) return;
    if (tab === "url") {
      setTimeout(() => urlRef.current?.focus(), 40);
    } else {
      setTimeout(() => searchRef.current?.focus(), 40);
    }
  }, [open, tab]);

  const q = query.toLowerCase().trim();

  // A different tab is a different catalog: drop its results. A new query on the same
  // tab keeps the old results on screen until the new ones arrive (no "Loading…" flash).
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the tab or open state changes
  useEffect(() => {
    setResults(null);
  }, [open, tab]);

  // Debounced daemon search for the active grid tab; a stale request is aborted.
  useEffect(() => {
    if (!open || tab === "url") return;
    const set: IconSet = tab === "brands" ? "si" : "lucide";
    const ctrl = new AbortController();
    setFailed(false);
    const timer = setTimeout(
      () => {
        searchIcons(set, q, ctrl.signal).then(setResults, (err: unknown) => {
          if ((err as { name?: string })?.name !== "AbortError") setFailed(true);
        });
      },
      q ? 150 : 0,
    );
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [open, tab, q]);

  function select(value: string) {
    onChange({ icon: value, iconUrl: null });
    setOpen(false);
    setQuery("");
  }

  function clear(e: React.MouseEvent) {
    e.stopPropagation();
    onChange({ icon: null, iconUrl: null });
  }

  const parsed = parseIcon(icon);
  const triggerLabel = parsed?.name ?? (iconUrl ? "Custom URL" : "Choose icon…");

  const tabBtn = `rounded-md px-2 py-0.5 font-medium text-[0.65rem] uppercase tracking-[0.16em] transition-colors ${focusRing}`;

  return (
    <div ref={rootRef} className="flex flex-col gap-1.5">
      {/* Trigger + clear: sibling buttons, never nested */}
      <div className="relative">
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className={`flex w-full items-center gap-2 rounded-lg border border-border bg-foreground/[0.04] py-1.5 pl-2.5 text-left text-sm transition-colors hover:bg-foreground/[0.06] ${focusRing} ${hasValue ? "pr-8" : "pr-2.5"}`}
        >
          <PickerTriggerIcon icon={icon} iconUrl={iconUrl} />
          <span className="flex-1 truncate text-muted-foreground">{triggerLabel}</span>
        </button>
        {hasValue && (
          <button
            type="button"
            onClick={clear}
            aria-label="Clear icon"
            className={`-translate-y-1/2 absolute top-1/2 right-2 grid size-5 shrink-0 place-items-center rounded text-muted-foreground/60 hover:text-foreground ${focusRing}`}
          >
            <X className="size-3" />
          </button>
        )}
      </div>

      {/* Expanded picker */}
      {open && (
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-foreground/[0.03] p-3">
          {/* Tabs */}
          <div className="flex gap-1">
            {(["brands", "icons", "url"] as Tab[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                aria-pressed={tab === t}
                className={`${tabBtn} ${
                  tab === t
                    ? "bg-foreground/[0.09] text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t === "brands" ? "Brands" : t === "icons" ? "Icons" : "URL"}
              </button>
            ))}
          </div>

          {tab === "url" ? (
            <input
              ref={urlRef}
              value={iconUrl ?? ""}
              onChange={(e) => onChange({ iconUrl: e.target.value || null, icon: null })}
              placeholder="https://example.com/icon.png"
              aria-label="Custom icon URL"
              className={`rounded-md border border-border bg-foreground/[0.04] px-2.5 py-1.5 text-sm placeholder:text-muted-foreground/50 focus-visible:border-accent/40 ${focusRing}`}
            />
          ) : (
            <>
              {/* Search */}
              <div className="relative">
                <Search className="absolute left-2 top-1/2 size-3 -translate-y-1/2 text-muted-foreground/50" />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label={tab === "brands" ? "Search brands" : "Search icons"}
                  placeholder={tab === "brands" ? "Search brands…" : "Search icons…"}
                  className={`w-full rounded-md border border-border bg-foreground/[0.04] py-1 pl-6 pr-2 text-sm placeholder:text-muted-foreground/50 focus-visible:border-accent/40 ${focusRing}`}
                />
              </div>

              {/* Grid */}
              <div className="grid max-h-44 grid-cols-6 gap-1.5 overflow-y-auto">
                {failed ? (
                  <span className="col-span-6 py-4 text-center text-muted-foreground/60 text-xs">
                    Icon search unavailable
                  </span>
                ) : results === null ? (
                  <span className="col-span-6 py-4 text-center text-muted-foreground/60 text-xs">
                    Loading…
                  </span>
                ) : results.length === 0 ? (
                  <span className="col-span-6 py-4 text-center text-muted-foreground/60 text-xs">
                    No results
                  </span>
                ) : (
                  results.map((r) => {
                    const value = `${r.set}:${r.name}`;
                    return (
                      <GridItem
                        key={value}
                        value={value}
                        title={r.title}
                        selected={icon === value}
                        onSelect={() => select(value)}
                      />
                    );
                  })
                )}
              </div>
              {!q && (
                <p className="text-center text-[0.65rem] text-muted-foreground/40">
                  Showing 60. Search to find more
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function GridItem({
  value,
  title,
  selected,
  onSelect,
}: {
  value: string;
  title: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      title={title}
      aria-label={title}
      aria-pressed={selected}
      className={`grid aspect-square size-full place-items-center rounded-lg p-1.5 transition-colors ${focusRing} ${
        selected ? "bg-accent/20 ring-1 ring-accent/40" : "hover:bg-foreground/[0.06]"
      }`}
    >
      <DaemonIcon icon={value} className="size-5 text-foreground/80" />
    </button>
  );
}

/** Small icon preview shown in the trigger button. */
function PickerTriggerIcon({ icon, iconUrl }: { icon?: string; iconUrl?: string }) {
  if (icon && parseIcon(icon)) {
    return <DaemonIcon icon={icon} className="size-4 text-foreground/70" />;
  }
  if (iconUrl) {
    return <Link className="size-4 shrink-0 text-muted-foreground/60" />;
  }
  return <span className="size-4 shrink-0 rounded bg-foreground/10" />;
}
