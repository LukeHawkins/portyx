import { launchShortcut } from "@web/lib/api";
import { resolveSearch } from "@web/lib/search";
import { useUiStore } from "@web/store/ui";
import type { ShortcutView } from "@shared";
import { useQuery } from "@tanstack/react-query";
import { fetchShortcuts } from "@web/lib/api";
import { Search } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ShortcutIcon } from "./tiles/shortcuts-tile";

/**
 * The search field beneath the clock: type a query to Google it, or a URL/host
 * to open it (resolved by `resolveSearch`). ⌘K focuses it. Matching shortcuts
 * appear in a dropdown as you type — Enter or click launches them.
 */
export function SearchBar() {
  const [value, setValue] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const [dismissed, setDismissed] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const openModalById = useUiStore((s) => s.openModalById);

  const { data } = useQuery({ queryKey: ["shortcuts"], queryFn: fetchShortcuts });
  const allShortcuts = data?.shortcuts ?? [];

  const q = value.trim().toLowerCase();
  const matches: ShortcutView[] = q.length >= 1
    ? allShortcuts.filter((s) => s.name.toLowerCase().includes(q)).slice(0, 6)
    : [];

  const open = matches.length > 0 && !dismissed;

  // Reset active index when matches change.
  useEffect(() => { setActiveIndex(-1); }, [matches.length]);

  useEffect(() => {
    inputRef.current?.focus();

    function onVisibilityChange() {
      if (document.visibilityState === "visible") inputRef.current?.focus();
    }
    document.addEventListener("visibilitychange", onVisibilityChange);

    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  function onInputFocus() {
    setDismissed(false);
  }

  function onInputBlur(e: React.FocusEvent<HTMLInputElement>) {
    // Keep open if focus moved into the portal dropdown (buttons use onMouseDown
    // + preventDefault so this only fires for genuine outside clicks).
    if (dropdownRef.current?.contains(e.relatedTarget as Node)) return;
    setDismissed(true);
  }

  function launch(shortcut: ShortcutView) {
    if (shortcut.kind === "utility") {
      openModalById(shortcut.target);
    } else if (shortcut.kind === "url") {
      window.location.href = shortcut.target;
    } else {
      launchShortcut(shortcut.id);
    }
    setValue("");
  }

  function onInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, matches.length - 1));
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
    // If a shortcut row is highlighted, launch it instead of searching.
    if (activeIndex >= 0 && matches[activeIndex]) {
      launch(matches[activeIndex]);
      return;
    }
    // If there's exactly one match and nothing is explicitly highlighted, launch it.
    if (matches.length === 1) {
      launch(matches[0]);
      return;
    }
    window.location.assign(resolveSearch(trimmed).url);
  }

  const rect = open ? formRef.current?.getBoundingClientRect() : null;

  return (
    <div className="relative">
      <form ref={formRef} onSubmit={onSubmit}>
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
          tabIndex={1}
          className={`h-13 w-full border bg-foreground/[0.04] pr-16 pl-11 text-foreground text-sm caret-accent transition-colors placeholder:text-muted-foreground focus-visible:bg-foreground/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
            open
              ? "rounded-t-2xl rounded-b-none border-border border-b-transparent focus-visible:border-accent/40"
              : "rounded-full border-border focus-visible:border-accent/40"
          }`}
        />
        <kbd className="-translate-y-1/2 pointer-events-none absolute top-1/2 right-4 rounded-md border border-border bg-foreground/[0.05] px-1.5 py-0.5 font-mono text-[0.65rem] text-muted-foreground">
          ⌘K
        </kbd>
      </form>

      {open && rect && createPortal(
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
          {matches.map((shortcut, i) => (
            <button
              key={shortcut.id}
              type="button"
              onMouseDown={(e) => { e.preventDefault(); launch(shortcut); }}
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
        </div>,
        document.body,
      )}
    </div>
  );
}
