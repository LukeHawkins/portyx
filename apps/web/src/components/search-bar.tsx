import { fetchServices, launchShortcut } from "@web/lib/api";
import { fetchHistory, recordHistory, recordTyped } from "@web/lib/history";
import {
  type HistoryResult,
  googleSearchUrl,
  nameContains,
  rankSearch,
  resolveSearch,
  serviceUrl,
} from "@web/lib/search";
import { useHistoryEnabled } from "@web/lib/use-history-enabled";
import { useAiAvailable } from "@web/lib/use-ai-available";
import { visibleShortcuts } from "@web/lib/utilities";
import { useRecordShortcut } from "@web/lib/use-record-shortcut";
import { useLook } from "@web/lib/use-look";
import { useTabIndex } from "@web/lib/use-tab-index";
import { useUiStore } from "@web/store/ui";
import { isHttpUrl, type ServiceStatus, type ShortcutView } from "@shared";
import { useQuery } from "@tanstack/react-query";
import { fetchShortcuts } from "@web/lib/api";
import { Clock, Search, Server } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ShortcutIcon } from "./tiles/shortcuts-tile";
import { focusRing } from "@web/components/ui/settings-primitives";

/**
 * The search field beneath the clock: type a query to Google it, or a URL/host
 * to open it (resolved by `resolveSearch`). ⌘K focuses it. Fuzzy-matched shortcuts,
 * then portyx's own history, appear in a dropdown as you type (`rankSearch`) —
 * Enter or click opens the row. Every launch is recorded to the history.
 */
export function SearchBar() {
  const tabIndex = useTabIndex("search");
  const [value, setValue] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const [dismissed, setDismissed] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const openModalById = useUiStore((s) => s.openModalById);

  const historyEnabled = useHistoryEnabled();
  const { record } = useRecordShortcut();
  const { data } = useQuery({ queryKey: ["shortcuts"], queryFn: fetchShortcuts });
  const aiAvailable = useAiAvailable();
  // Tools that need a missing AI backend stay in the config but are not searchable.
  const allShortcuts = useMemo(
    () => visibleShortcuts(data?.shortcuts ?? [], aiAvailable),
    [data, aiAvailable],
  );

  // Live localhost services (kept fresh by SSE); matched below shortcuts.
  const { data: servicesData } = useQuery({ queryKey: ["services"], queryFn: fetchServices });
  const services = servicesData?.services;

  // History is fetched once the field is focused. It auto-focuses on mount, so in
  // practice this runs right after the first paint, never in the render path.
  const [historyWanted, setHistoryWanted] = useState(false);
  const { data: historyData } = useQuery({
    queryKey: ["history"],
    queryFn: fetchHistory,
    enabled: historyWanted && historyEnabled,
  });
  const entries = historyEnabled ? historyData?.entries : undefined;

  const q = value.trim();
  const {
    shortcuts: shortcutMatches,
    services: serviceMatches,
    history: historyMatches,
  } = useMemo(
    () => rankSearch(q, allShortcuts, entries ?? [], Date.now(), services ?? []),
    [q, allShortcuts, entries, services],
  );
  const total = shortcutMatches.length + serviceMatches.length + historyMatches.length;

  const open = total > 0 && !dismissed;
  // Nothing matched and the entry is not a URL: say what Enter will do.
  const showHint = q !== "" && total === 0 && !dismissed && resolveSearch(q).kind === "query";

  // Reset the highlight when the query or the result count changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: q and total are the triggers
  useEffect(() => { setActiveIndex(-1); }, [total, q]);

  // The Calm look keeps the page quiet: no focus on load (⌘K, Tab and a pointer move still show it).
  const calm = useLook() === "calm";
  useEffect(() => {
    if (calm) {
      if (document.activeElement === inputRef.current) inputRef.current?.blur();
    } else {
      inputRef.current?.focus();
    }

    // Never pull focus out of an open dialog.
    const dialogOpen = () => document.querySelector("dialog[open]") !== null;
    function onVisibilityChange() {
      if (!calm && document.visibilityState === "visible" && !dialogOpen()) {
        inputRef.current?.focus();
      }
    }
    document.addEventListener("visibilitychange", onVisibilityChange);

    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (!dialogOpen()) inputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [calm]);

  function onInputFocus() {
    setDismissed(false);
    setHistoryWanted(true);
  }

  function onInputBlur(e: React.FocusEvent<HTMLInputElement>) {
    // Keep open if focus moved into the portal dropdown (buttons use onMouseDown
    // + preventDefault so this only fires for genuine outside clicks).
    if (dropdownRef.current?.contains(e.relatedTarget as Node)) return;
    setDismissed(true);
  }

  function launch(shortcut: ShortcutView) {
    // record() also refreshes the history query, harmless when the page navigates away.
    if (shortcut.kind === "utility") {
      void record(shortcut.id);
      openModalById(shortcut.target);
    } else if (shortcut.kind === "url") {
      // Only ever navigate to (and record) http(s), whatever the config holds.
      if (isHttpUrl(shortcut.target)) {
        void record(shortcut.id);
        window.location.href = shortcut.target;
      }
    } else {
      void record(shortcut.id);
      launchShortcut(shortcut.id);
    }
    setValue("");
  }

  function openService(service: ServiceStatus) {
    window.location.assign(serviceUrl(service));
    setValue("");
  }

  function openHistory(item: HistoryResult) {
    // Defence in depth: only ever navigate to http(s), whatever the daemon sent.
    if (item.kind === "url" && !isHttpUrl(item.value)) return;
    const target = item.kind === "url" ? item.value : googleSearchUrl(item.value);
    if (!isHttpUrl(target)) return;
    if (historyEnabled) void recordHistory(item);
    window.location.assign(target);
  }

  function activate(index: number) {
    const nShortcuts = shortcutMatches.length;
    if (index < nShortcuts) launch(shortcutMatches[index]);
    else if (index < nShortcuts + serviceMatches.length) openService(serviceMatches[index - nShortcuts]);
    else openHistory(historyMatches[index - nShortcuts - serviceMatches.length]);
  }

  function onInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, total - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, -1));
    } else if (e.key === "Escape") {
      setValue("");
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) return;
    // If a row is highlighted, open it instead of searching.
    if (open && activeIndex >= 0 && activeIndex < total) {
      activate(activeIndex);
      return;
    }
    const resolution = resolveSearch(trimmed);
    // Exactly one shortcut match (history rows do not count) whose name really contains
    // the query launches, unless the entry is clearly a URL.
    if (
      open &&
      resolution.kind === "query" &&
      shortcutMatches.length === 1 &&
      nameContains(shortcutMatches[0], trimmed)
    ) {
      launch(shortcutMatches[0]);
      return;
    }
    // Exactly one match overall among shortcuts and services: a lone service launches too.
    if (
      open &&
      resolution.kind === "query" &&
      shortcutMatches.length === 0 &&
      serviceMatches.length === 1 &&
      nameContains(serviceMatches[0], trimmed)
    ) {
      openService(serviceMatches[0]);
      return;
    }
    // Defence in depth: `resolveSearch` only returns http(s), but check at the sink.
    
    if (!isHttpUrl(resolution.url)) return;
    if (historyEnabled) void recordTyped(resolution, trimmed);
    window.location.assign(resolution.url);
  }

  const rect = open || showHint ? formRef.current?.getBoundingClientRect() : null;

  return (
    <div className="search-bar-wrap relative">
      <form ref={formRef} onSubmit={onSubmit} className="search-bar">
        <Search
          className="-translate-y-1/2 pointer-events-none absolute top-1/2 left-4 size-4 text-muted-foreground"
          aria-hidden
        />
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={onInputKeyDown}
          onFocus={onInputFocus}
          onBlur={onInputBlur}
          aria-label="Search Google, type a URL, or find a shortcut"
          placeholder="Search Google or type a URL"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          tabIndex={tabIndex}
          className={`h-13 w-full border bg-foreground/[0.04] pr-16 pl-11 text-foreground text-sm caret-accent transition-colors placeholder:text-muted-foreground focus-visible:bg-foreground/[0.06] ${focusRing} ${
 open || showHint
 ? "rounded-t-2xl rounded-b-none border-border border-b-transparent focus-visible:border-accent/40"
 : "rounded-full border-border focus-visible:border-accent/40"
 }`}
        />
        <kbd className="-translate-y-1/2 pointer-events-none absolute top-1/2 right-4 rounded-md border border-border bg-foreground/[0.05] px-1.5 py-0.5 font-mono text-[0.65rem] text-muted-foreground">
          ⌘K
        </kbd>
      </form>

      {(open || showHint) && rect && createPortal(
        <div
          style={{
            position: "fixed",
            top: rect.bottom,
            left: rect.left,
            width: rect.width,
            zIndex: 9999,
          }}
          ref={dropdownRef}
          className="overflow-hidden rounded-b-2xl border border-border border-t-0 bg-background/95 shadow-lg backdrop-blur-sm"
        >
          {showHint && (
            <p role="status" className="px-4 py-2.5 text-muted-foreground/70 text-sm">
              No matches: Enter searches the web
            </p>
          )}
          {shortcutMatches.map((shortcut, i) => (
            <button
              key={shortcut.id}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                launch(shortcut);
              }}
              onMouseEnter={() => setActiveIndex(i)}
              className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors last:rounded-b-2xl ${
                i === activeIndex ? "bg-foreground/[0.07]" : "hover:bg-foreground/[0.04]"
              }`}
            >
              <span className="grid size-7 shrink-0 place-items-center rounded-lg border border-border bg-foreground/[0.04]">
                <ShortcutIcon shortcut={shortcut} />
              </span>
              <span className="flex-1 truncate text-foreground">{shortcut.name}</span>
              {shortcut.category && (
                <span className="shrink-0 text-[0.65rem] text-muted-foreground/50 uppercase tracking-[0.12em]">
                  {shortcut.category}
                </span>
              )}
              <kbd className="shrink-0 rounded border border-border bg-foreground/[0.05] px-1.5 py-0.5 font-mono text-[0.65rem] text-muted-foreground/60">
                ↵
              </kbd>
            </button>
          ))}
          {serviceMatches.map((service, k) => {
            const i = shortcutMatches.length + k;
            return (
              <button
                key={`service:${service.port}`}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  openService(service);
                }}
                onMouseEnter={() => setActiveIndex(i)}
                className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors last:rounded-b-2xl ${
                  i === activeIndex ? "bg-foreground/[0.07]" : "hover:bg-foreground/[0.04]"
                } ${k === 0 && shortcutMatches.length > 0 ? "border-border border-t" : ""}`}
              >
                <span className="grid size-7 shrink-0 place-items-center">
                  <Server className="size-3.5 text-muted-foreground/70" aria-hidden />
                </span>
                <span className="flex-1 truncate text-foreground">{service.name}</span>
                <span className="shrink-0 font-mono text-[0.65rem] text-muted-foreground/60">
                  :{service.port}
                </span>
                <kbd className="shrink-0 rounded border border-border bg-foreground/[0.05] px-1.5 py-0.5 font-mono text-[0.65rem] text-muted-foreground/60">
                  ↵
                </kbd>
              </button>
            );
          })}
          {historyMatches.map((item, j) => {
            const i = shortcutMatches.length + serviceMatches.length + j;
            const Icon = item.kind === "url" ? Clock : Search;
            return (
              <button
                key={`${item.kind}:${item.value}`}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  openHistory(item);
                }}
                onMouseEnter={() => setActiveIndex(i)}
                className={`flex w-full items-center gap-3 px-4 py-2 text-left text-sm transition-colors last:rounded-b-2xl ${
                  i === activeIndex ? "bg-foreground/[0.07]" : "hover:bg-foreground/[0.04]"
                } ${j === 0 && shortcutMatches.length + serviceMatches.length > 0 ? "border-border border-t" : ""}`}
              >
                <span className="grid size-7 shrink-0 place-items-center">
                  <Icon className="size-3.5 text-muted-foreground/70" aria-hidden />
                </span>
                <span className="flex-1 truncate text-foreground/90">{item.value}</span>
                <kbd className="shrink-0 rounded border border-border bg-foreground/[0.05] px-1.5 py-0.5 font-mono text-[0.65rem] text-muted-foreground/60">
                  ↵
                </kbd>
              </button>
            );
          })}
        </div>,
        document.body,
      )}
    </div>
  );
}
