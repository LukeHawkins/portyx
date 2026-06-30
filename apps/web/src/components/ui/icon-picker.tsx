import { LUCIDE_ICONS, type LucideIconComponent } from "@web/lib/lucide-icons";
import { loadSI, type SIIcon, useSIIcon } from "@web/lib/si-icons";
import { Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type Tab = "brands" | "icons";

interface IconPickerProps {
  value?: string;
  onChange: (icon: string | null) => void;
}

/**
 * Inline icon picker for shortcut forms. Shows a trigger button (current icon or
 * placeholder); clicking expands a search + two-tab grid: Brands (Simple Icons)
 * and Icons (curated Lucide set). Selecting an icon calls `onChange("si:slug")`
 * or `onChange("lucide:Name")`; clearing calls `onChange(null)`.
 */
export function IconPicker({ value, onChange }: IconPickerProps) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("brands");
  const [query, setQuery] = useState("");
  const [siAll, setSiAll] = useState<SIIcon[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);

  // Load SI when picker opens for the first time.
  useEffect(() => {
    if (open && siAll.length === 0) {
      loadSI().then((map) => setSiAll([...map.values()]));
    }
  }, [open, siAll.length]);

  // Focus search when opened.
  useEffect(() => {
    if (open) setTimeout(() => searchRef.current?.focus(), 40);
  }, [open]);

  const q = query.toLowerCase().trim();

  const siResults: SIIcon[] = q
    ? siAll.filter((i) => i.title.toLowerCase().includes(q) || i.slug.includes(q)).slice(0, 60)
    : siAll.slice(0, 60);

  const lucideEntries = Object.entries(LUCIDE_ICONS);
  const lucideResults = q
    ? lucideEntries.filter(([name]) => name.toLowerCase().includes(q))
    : lucideEntries;

  function select(icon: string) {
    onChange(icon);
    setOpen(false);
    setQuery("");
  }

  function clear(e: React.MouseEvent) {
    e.stopPropagation();
    onChange(null);
  }

  const kind = value?.startsWith("si:") ? "si" : value?.startsWith("lucide:") ? "lucide" : null;
  const slug = kind === "si" ? value!.slice(3) : null;
  const lucideName = kind === "lucide" ? value!.slice(7) : null;

  const tabBtn =
    "rounded-md px-2 py-0.5 font-medium text-[0.65rem] uppercase tracking-[0.16em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40";

  return (
    <div className="flex flex-col gap-1.5">
      {/* Trigger */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 rounded-lg border border-border bg-foreground/[0.04] px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-foreground/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
      >
        <PickerTriggerIcon slug={slug} lucideName={lucideName} />
        <span className="flex-1 text-muted-foreground">
          {value ? (slug ?? lucideName ?? "Icon set") : "Choose icon…"}
        </span>
        {value && (
          <span
            onClick={clear}
            role="button"
            tabIndex={0}
            aria-label="Clear icon"
            onKeyDown={(e) => e.key === "Enter" && clear(e as unknown as React.MouseEvent)}
            className="grid size-4 place-items-center rounded text-muted-foreground/60 hover:text-foreground"
          >
            <X className="size-3" />
          </span>
        )}
      </button>

      {/* Expanded picker */}
      {open && (
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-foreground/[0.03] p-3">
          {/* Tabs */}
          <div className="flex gap-1">
            {(["brands", "icons"] as Tab[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`${tabBtn} ${
                  tab === t
                    ? "bg-foreground/[0.09] text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t === "brands" ? "Brands" : "Icons"}
              </button>
            ))}
          </div>

          {/* Search */}
          <div className="relative">
            <Search className="absolute left-2 top-1/2 size-3 -translate-y-1/2 text-muted-foreground/50" />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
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
                siResults.map((icon) => (
                  <SIGridItem
                    key={icon.slug}
                    icon={icon}
                    selected={value === `si:${icon.slug}`}
                    onSelect={() => select(`si:${icon.slug}`)}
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
                  selected={value === `lucide:${name}`}
                  onSelect={() => select(`lucide:${name}`)}
                />
              ))
            )}
          </div>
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
      className={`grid aspect-square size-full place-items-center rounded-lg p-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
        selected ? "bg-accent/20 ring-1 ring-accent/40" : "hover:bg-foreground/[0.06]"
      }`}
    >
      <Icon className="size-5 text-foreground/80" />
    </button>
  );
}

/** Small icon preview shown in the trigger button before the picker opens. */
function PickerTriggerIcon({
  slug,
  lucideName,
}: {
  slug: string | null;
  lucideName: string | null;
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
  return <span className="size-4 shrink-0 rounded bg-foreground/10" />;
}
