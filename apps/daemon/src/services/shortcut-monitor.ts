import { basename } from "node:path";
import type { Shortcut, ShortcutKind, ShortcutView } from "@shared";
import type { ConfigStore } from "./config-store";
import type { EventBus } from "./event-bus";
import { createMutex, type Mutex } from "./mutex";
import type { ShortcutIcons } from "./shortcut-icons";

/**
 * Resolves the user's stored shortcuts into the `ShortcutView[]` the dashboard
 * renders, and pushes the snapshot over SSE — the shortcuts analogue of
 * `ServiceMonitor`, minus the polling loop (shortcuts only change when the user
 * edits them). `refresh()` is the instant path: it builds views from config plus
 * whatever icon/title metadata is already cached, so a mutation route can respond
 * immediately. `warm()` is the slow path: it fetches metadata for any URL shortcut
 * not yet cached, then re-publishes — kicked off in the background after a mutation
 * and at startup, so titles/favicons stream in without blocking the request.
 */
export class ShortcutMonitor {
  private readonly store: ConfigStore;
  private readonly bus: EventBus;
  private readonly icons: ShortcutIcons;
  private snapshot: ShortcutView[] = [];
  // One warm at a time: each run reads the config inside the lock, so an older run can
  // never prune an entry a newer run (with newer shortcuts) just fetched.
  private readonly warmLock: Mutex = createMutex();
  /**
   * Owner-created shortcuts, by id, with the target + icon they were approved for.
   * Trust rule (blind SSRF): a shortcut the owner creates or edits through the API
   * (same-origin UI) may point at loopback/private hosts, so local dev shortcuts get
   * titles and favicons. A shortcut that arrived any other way (import, restore, the
   * `config.json` watcher, or a restart) is fetched only when its host is public. An
   * already cached local entry survives a restart; only a cache miss needs the owner
   * to re-save the shortcut.
   */
  private readonly trusted = new Map<string, string>();

  constructor(store: ConfigStore, bus: EventBus, icons: ShortcutIcons) {
    this.store = store;
    this.bus = bus;
    this.icons = icons;
  }

  /** The latest resolved snapshot — what a freshly-connected SSE client / GET gets. */
  get shortcuts(): ShortcutView[] {
    return this.snapshot;
  }

  /**
   * Rebuild the snapshot from config + already-cached metadata (no network) and
   * publish it if it changed. Fast; safe to await on the mutation path.
   */
  async refresh(): Promise<ShortcutView[]> {
    const config = await this.store.read();
    const views = await Promise.all(config.shortcuts.map((s) => this.toView(s)));
    this.publishIfChanged(views);
    return this.snapshot;
  }

  /** Mark a shortcut the owner just created or edited through the API as allowed to be local. */
  trust(shortcut: Shortcut): void {
    this.trusted.set(shortcut.id, trustKey(shortcut));
  }

  /**
   * Fetch + cache metadata for any URL shortcut not yet fetched, then re-publish
   * if anything was warmed. Background work — never on a request's critical path.
   */
  warm(): Promise<void> {
    return this.warmLock(() => this.runWarm());
  }

  private async runWarm(): Promise<void> {
    const config = await this.store.read();
    const pageUrls: string[] = [];
    const overrides: { iconUrl: string; trustedOrigin?: string }[] = [];
    const trustedUrls = new Set<string>();
    const untrustedUrls = new Set<string>();
    for (const s of config.shortcuts) {
      const owned = this.trusted.get(s.id) === trustKey(s);
      const bucket = owned ? trustedUrls : untrustedUrls;
      if (s.kind === "url") bucket.add(s.target);
      if (s.iconUrl) bucket.add(s.iconUrl);
      if (s.kind === "url") pageUrls.push(s.target);
      if (s.iconUrl) {
        const trustedOrigin = s.kind === "url" ? originOf(s.target) : undefined;
        overrides.push(
          trustedOrigin ? { iconUrl: s.iconUrl, trustedOrigin } : { iconUrl: s.iconUrl },
        );
      }
    }
    // One batch: fetch what is missing, prune what no shortcut uses, write the index once.
    const publicOnly = new Set([...untrustedUrls].filter((u) => !trustedUrls.has(u)));
    if (await this.icons.warmBatch({ pageUrls, overrides, publicOnly })) await this.refresh();
  }

  /** Resolve one shortcut: override → fetched meta → derived fallback (name + icon). */
  private async toView(s: Shortcut): Promise<ShortcutView> {
    const meta = s.kind === "url" ? await this.icons.resolve(s.target) : {};
    const view: ShortcutView = {
      id: s.id,
      kind: s.kind,
      target: s.target,
      category: s.category,
      pinned: s.pinned,
      name: s.name ?? meta.title ?? deriveShortcutName(s.kind, s.target),
    };
    // The browser never loads a remote image: a user override is fetched and cached
    // by the daemon like a favicon and served from the same-origin icon route.
    const overrideHash = s.iconUrl ? await this.icons.resolveOverride(s.iconUrl) : undefined;
    const hash = overrideHash ?? meta.iconHash;
    if (hash) view.iconUrl = `/api/shortcuts/icons/${hash}`;
    if (s.icon) view.icon = s.icon;
    return view;
  }

  private publishIfChanged(views: ShortcutView[]): void {
    if (JSON.stringify(views) !== JSON.stringify(this.snapshot)) {
      this.snapshot = views;
      this.bus.publish({ type: "shortcuts", data: { shortcuts: views } });
    }
  }
}

function trustKey(s: Shortcut): string {
  return `${s.kind}\n${s.target}\n${s.iconUrl ?? ""}`;
}

function originOf(url: string): string | undefined {
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}

/**
 * A readable fallback name when there's no override and no fetched title: the
 * host (sans `www.`) for a URL, or the app's base name (sans `.app`) for an app.
 */
export function deriveShortcutName(kind: ShortcutKind, target: string): string {
  if (kind === "url") {
    try {
      return new URL(target).hostname.replace(/^www\./, "");
    } catch {
      return target;
    }
  }
  if (kind === "utility") return target; // target is the utilityId; form always sets a name override
  return basename(target).replace(/\.app$/i, "");
}
