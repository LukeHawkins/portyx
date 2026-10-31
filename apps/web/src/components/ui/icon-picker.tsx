import { LUCIDE_ICONS, type LucideIconComponent } from "@web/lib/lucide-icons";
import { loadSI, type SIIcon, useSIIcon } from "@web/lib/si-icons";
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

/**
 * Inline icon picker for shortcut forms. Trigger shows the active icon (SI,
 * Lucide, or URL); expands to three tabs: Brands (Simple Icons, lazy-loaded),
 * Icons (curated Lucide set), and URL (custom image URL). Selecting a brand or
 * icon clears iconUrl; typing a URL clears icon.
 */
export function IconPicker({ icon, iconUrl, onChange }: IconPickerProps) {
  const hasValue = !!(icon || iconUrl);
  const [open, setOpen] = useState(false);
  // Default to "url" tab if the shortcut already has a URL icon, so the user sees it immediately.
  const [tab, setTab] = useState<Tab>(() => (iconUrl && !icon ? "url" : "brands"));
  const [query, setQuery] = useState("");
  const [siAll, setSiAll] = useState<SIIcon[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open && siAll.length === 0) {
      loadSI().then((map) => setSiAll([...map.values()]));
    }
  }, [open, siAll.length]);

  useEffect(() => {
    if (!open) return;
    if (tab === "url") {
      setTimeout(() => urlRef.current?.focus(), 40);
    } else {
      setTimeout(() => searchRef.current?.focus(), 40);
    }
  }, [open, tab]);

  const q = query.toLowerCase().trim();

  const siResults: SIIcon[] = q
    ? siAll.filter((i) => i.title.toLowerCase().includes(q) || i.slug.includes(q)).slice(0, 60)
    : siAll.slice(0, 60);

  const lucideEntries = Object.entries(LUCIDE_ICONS);
  const lucideResults = q
    ? lucideEntries.filter(([name]) => name.toLowerCase().includes(q)).slice(0, 60)
    : lucideEntries.slice(0, 60);

  function select(value: string) {
    onChange({ icon: value, iconUrl: null });
    setOpen(false);
    setQuery("");
  }

  function clear(e: React.MouseEvent) {
    e.stopPropagation();
    onChange({ icon: null, iconUrl: null });
  }

  const kind = icon?.startsWith("si:") ? "si" : icon?.startsWith("lucide:") ? "lucide" : null;
  const slug = kind === "si" ? icon!.slice(3) : null;
  const lucideName = kind === "lucide" ? icon!.slice(7) : null;

  const triggerLabel = slug ?? lucideName ?? (iconUrl ? "Custom URL" : "Choose icon…");

  const tabBtn =
    "rounded-md px-2 py-0.5 font-medium text-[0.65rem] uppercase tracking-[0.16em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40";

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape bubbles up from the focusable controls inside
    <div
      className="flex flex-col gap-1.5"
      onKeyDown={(e) => {
        // Escape closes only the picker, never the form dialog around it.
        if (e.key !== "Escape" || !open) return;
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }}
    >
      {/* Trigger + clear: sibling buttons, never nested */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className={`flex w-full items-center gap-2 rounded-lg border border-border bg-foreground/[0.04] py-1.5 pl-2.5 text-left text-sm transition-colors hover:bg-foreground/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 ${hasValue ? "pr-8" : "pr-2.5"}`}
        >
          <PickerTriggerIcon slug={slug} lucideName={lucideName} iconUrl={iconUrl} />
          <span className="flex-1 truncate text-muted-foreground">{triggerLabel}</span>
        </button>
        {hasValue && (
          <button
            type="button"
            onClick={clear}
            aria-label="Clear icon"
            className="-translate-y-1/2 absolute top-1/2 right-2 grid size-5 shrink-0 place-items-center rounded text-muted-foreground/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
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
              className="rounded-md border border-border bg-foreground/[0.04] px-2.5 py-1.5 text-sm placeholder:text-muted-foreground/50 focus-visible:border-accent/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/30"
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
                  className="w-full rounded-md border border-border bg-foreground/[0.04] py-1 pl-6 pr-2 text-sm placeholder:text-muted-foreground/50 focus-visible:border-accent/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/30"
                />
              </div>

              {/* Grid */}
              <div className="grid max-h-44 grid-cols-6 gap-1.5 overflow-y-auto">
                {tab === "brands" ? (
                  siAll.length === 0 ? (
                    <span className="col-span-6 py-4 text-center text-muted-foreground/60 text-xs">
                      Loading…
                    </span>
                  ) : siResults.length === 0 ? (
                    <span className="col-span-6 py-4 text-center text-muted-foreground/60 text-xs">
                      No results
                    </span>
                  ) : (
                    siResults.map((si) => (
                      <SIGridItem
                        key={si.slug}
                        icon={si}
                        selected={icon === `si:${si.slug}`}
                        onSelect={() => select(`si:${si.slug}`)}
                      />
                    ))
                  )
                ) : lucideResults.length === 0 ? (
                  <span className="col-span-6 py-4 text-center text-muted-foreground/60 text-xs">
                    No results
                  </span>
                ) : (
                  lucideResults.map(([name, Icon]) => (
                    <LucideGridItem
                      key={name}
                      name={name}
                      Icon={Icon}
                      selected={icon === `lucide:${name}`}
                      onSelect={() => select(`lucide:${name}`)}
                    />
                  ))
                )}
              </div>
              {!q && (
                <p className="text-center text-[0.65rem] text-muted-foreground/40">
                  Showing 60 — search to find more
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function SIGridItem({
  icon,
  selected,
  onSelect,
}: {
  icon: SIIcon;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      title={icon.title}
      aria-label={icon.title}
      aria-pressed={selected}
      className={`grid aspect-square size-full place-items-center rounded-lg p-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
        selected ? "bg-accent/20 ring-1 ring-accent/40" : "hover:bg-foreground/[0.06]"
      }`}
    >
      <span
        // biome-ignore lint/security/noDangerouslySetInnerHtml: SVGs are from the simple-icons npm package, not user input
        dangerouslySetInnerHTML={{ __html: icon.svg }}
        style={{ color: `#${icon.hex}` }}
        className="size-5 [&>svg]:size-5 [&>svg]:fill-current"
      />
    </button>
  );
}

function LucideGridItem({
  name,
  Icon,
  selected,
  onSelect,
}: {
  name: string;
  Icon: LucideIconComponent;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      title={name}
      aria-label={name}
      aria-pressed={selected}
      className={`grid aspect-square size-full place-items-center rounded-lg p-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
        selected ? "bg-accent/20 ring-1 ring-accent/40" : "hover:bg-foreground/[0.06]"
      }`}
    >
      <Icon className="size-5 text-foreground/80" />
    </button>
  );
}

/** Small icon preview shown in the trigger button. */
function PickerTriggerIcon({
  slug,
  lucideName,
  iconUrl,
}: {
  slug: string | null;
  lucideName: string | null;
  iconUrl?: string;
}) {
  const siIcon = useSIIcon(slug);

  if (slug && siIcon) {
    return (
      <span
        // biome-ignore lint/security/noDangerouslySetInnerHtml: SVGs are from the simple-icons npm package, not user input
        dangerouslySetInnerHTML={{ __html: siIcon.svg }}
        style={{ color: `#${siIcon.hex}` }}
        className="size-4 shrink-0 [&>svg]:size-4 [&>svg]:fill-current"
      />
    );
  }
  if (lucideName) {
    const Icon = LUCIDE_ICONS[lucideName];
    if (Icon) return <Icon className="size-4 shrink-0 text-foreground/70" />;
  }
  if (iconUrl) {
    return <Link className="size-4 shrink-0 text-muted-foreground/60" />;
  }
  return <span className="size-4 shrink-0 rounded bg-foreground/10" />;
}
