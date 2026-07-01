import { resolveSearch } from "@web/lib/search";
import { Search } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";

/**
 * The search field beneath the clock: type a query to Google it, or a URL/host
 * to open it (resolved by `resolveSearch`). ⌘K focuses it — a full command
 * palette over services + shortcuts is post-MVP (PLAN.md "Later").
 */
export function SearchBar() {
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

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

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) return;
    window.location.assign(resolveSearch(trimmed).url);
  }

  return (
    <form onSubmit={onSubmit} className="relative">
      <Search
        className="-translate-y-1/2 pointer-events-none absolute top-1/2 left-4 size-4 text-muted-foreground"
        aria-hidden
      />
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Tab" && !e.shiftKey) {
            const first = document.querySelector<HTMLElement>("[data-quick-launch] button");
            if (first) { e.preventDefault(); first.focus(); }
          }
        }}
        aria-label="Search Google or type a URL"
        placeholder="Search Google or type a URL"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        className="h-13 w-full rounded-full border border-border bg-foreground/[0.04] pr-16 pl-11 text-foreground text-sm caret-accent transition-colors placeholder:text-muted-foreground focus-visible:border-accent/40 focus-visible:bg-foreground/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      />
      <kbd className="-translate-y-1/2 pointer-events-none absolute top-1/2 right-4 rounded-md border border-border bg-foreground/[0.05] px-1.5 py-0.5 font-mono text-[0.65rem] text-muted-foreground">
        ⌘K
      </kbd>
    </form>
  );
}
