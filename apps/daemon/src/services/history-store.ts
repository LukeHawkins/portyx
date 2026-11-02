import { mkdir, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  frecency,
  HISTORY_KINDS,
  HISTORY_MAX_ENTRIES,
  HISTORY_VALUE_MAX,
  HISTORY_VISITS_KEPT,
  type HistoryEntry,
  type HistoryKind,
  isHttpUrl,
} from "@shared";
import { DATA_DIR_MODE, defaultConfigDir, writeJsonAtomic } from "./config-store";
import { createMutex, type Mutex } from "./mutex";

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** A persisted entry is trustworthy only if it has the fields `frecency()` iterates. */
function isValidEntry(v: unknown): v is HistoryEntry {
  if (!isObject(v)) return false;
  if (!HISTORY_KINDS.includes(v.kind as HistoryKind)) return false;
  if (typeof v.value !== "string" || v.value === "" || v.value.length > HISTORY_VALUE_MAX) {
    return false;
  }
  if (v.kind === "url" && !isHttpUrl(v.value)) return false;
  if (typeof v.count !== "number" || !Number.isFinite(v.count) || v.count < 0) return false;
  if (!Array.isArray(v.visits)) return false;
  return v.visits.every((t) => typeof t === "number" && Number.isFinite(t));
}

/** Newest visit time, 0 if none. Breaks frecency ties so the oldest entry goes first. */
function lastVisit(e: HistoryEntry): number {
  return e.visits[e.visits.length - 1] ?? 0;
}

/**
 * Disk-backed search history (`history.json`, next to `config.json`). Same shape
 * as `TodoStore`: in-memory cache after the first read, atomic writes, and a mutex
 * around each read-modify-write. Never logs an entry `value` (privacy).
 */
export class HistoryStore {
  private readonly dir: string;
  private readonly file: string;
  private cache: HistoryEntry[] | null = null;
  private loading: Promise<HistoryEntry[]> | null = null;
  private readonly mutate: Mutex = createMutex();

  constructor(dir: string = defaultConfigDir()) {
    this.dir = dir;
    this.file = join(dir, "history.json");
  }

  /**
   * Read the entries. A missing file is empty. A corrupt file, or one holding any
   * invalid entry, is renamed to `history.json.corrupt-<timestamp>` (never deleted)
   * before the valid entries are kept. Concurrent cold reads share one load.
   */
  read(): Promise<HistoryEntry[]> {
    if (this.cache) return Promise.resolve(this.cache);
    this.loading ??= this.load().finally(() => {
      this.loading = null;
    });
    return this.loading;
  }

  private async load(): Promise<HistoryEntry[]> {
    let raw: string;
    try {
      raw = await readFile(this.file, "utf8");
    } catch {
      this.cache = [];
      return this.cache;
    }
    let entries: HistoryEntry[] = [];
    let problem: string | null = null;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!isObject(parsed) || !Array.isArray(parsed.entries)) throw new Error("bad shape");
      entries = parsed.entries.filter(isValidEntry);
      if (entries.length !== parsed.entries.length) problem = "had invalid entries";
    } catch {
      problem = "was corrupt";
    }
    if (problem) {
      const moved = `${this.file}.corrupt-${Date.now()}`;
      try {
        await mkdir(this.dir, { recursive: true, mode: DATA_DIR_MODE });
        await rename(this.file, moved);
        console.warn(`history.json ${problem}: moved it aside, keeping the valid entries`);
      } catch {
        console.warn(`history.json ${problem} and could not be moved aside`);
      }
    }
    this.cache = entries;
    return entries;
  }

  /** Record one use at `now`: update or create the entry, then evict above the cap. */
  record(kind: HistoryKind, value: string, now: number): Promise<void> {
    return this.mutate(async () => {
      const current = await this.read();
      const existing = current.find((e) => e.kind === kind && e.value === value);
      const updated: HistoryEntry = existing
        ? {
            ...existing,
            visits: [...existing.visits, now].slice(-HISTORY_VISITS_KEPT),
            count: existing.count + 1,
          }
        : { kind, value, visits: [now], count: 1 };
      let next = existing
        ? current.map((e) => (e === existing ? updated : e))
        : [...current, updated];
      if (next.length > HISTORY_MAX_ENTRIES) {
        const keep = new Set(
          [...next]
            .sort((a, b) => frecency(b, now) - frecency(a, now) || lastVisit(b) - lastVisit(a))
            .slice(0, HISTORY_MAX_ENTRIES),
        );
        next = next.filter((e) => keep.has(e));
      }
      await this.write(next);
    });
  }

  /** Remove all history and delete `history.json`. Idempotent: a missing file is fine. */
  clear(): Promise<void> {
    return this.mutate(async () => {
      await this.read();
      await rm(this.file, { force: true });
      this.cache = [];
    });
  }

  private async write(entries: HistoryEntry[]): Promise<void> {
    await writeJsonAtomic(this.dir, this.file, { entries });
    this.cache = entries;
  }
}
