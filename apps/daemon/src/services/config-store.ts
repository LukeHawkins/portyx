import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { PortyxConfig, Settings, SettingsPatch } from "@shared";

/**
 * Sensible defaults for a fresh install. Location bootstraps from the optional
 * DEFAULT_* env vars (see `.env.example`), falling back to London.
 */
export function defaultConfig(): PortyxConfig {
  return {
    services: [],
    shortcuts: [],
    settings: {
      theme: "dark",
      wallpaper: null,
      location: {
        lat: Number(process.env.DEFAULT_LAT) || 51.5074,
        lon: Number(process.env.DEFAULT_LON) || -0.1278,
        label: process.env.DEFAULT_LOCATION_LABEL || "London",
      },
      intervals: {
        services: 5_000,
        nowPlaying: 2_000,
        weather: 900_000,
      },
      gateway: {
        baseUrl: process.env.VITE_GATEWAY_URL || "https://localhost",
      },
    },
  };
}

/**
 * Default config directory: `~/Library/Application Support/portyx`. Overridable
 * via PORTYX_CONFIG_DIR (used by tests to point at a throwaway directory).
 */
export function defaultConfigDir(): string {
  return (
    process.env.PORTYX_CONFIG_DIR ?? join(homedir(), "Library", "Application Support", "portyx")
  );
}

/** A persisted document is untrusted: any field may be missing or stale-schema. */
type PersistedConfig = {
  services?: unknown;
  shortcuts?: unknown;
  settings?: Partial<Settings>;
};

/** Layer a persisted (possibly partial / older-schema) document over defaults. */
function withDefaults(parsed: PersistedConfig): PortyxConfig {
  const d = defaultConfig();
  const s: Partial<Settings> = parsed.settings ?? {};
  return {
    services: Array.isArray(parsed.services) ? parsed.services : d.services,
    shortcuts: Array.isArray(parsed.shortcuts) ? parsed.shortcuts : d.shortcuts,
    settings: {
      theme: s.theme ?? d.settings.theme,
      wallpaper: s.wallpaper !== undefined ? s.wallpaper : d.settings.wallpaper,
      location: { ...d.settings.location, ...s.location },
      intervals: { ...d.settings.intervals, ...s.intervals },
      gateway: { ...d.settings.gateway, ...s.gateway },
    },
  };
}

/** Apply a validated settings patch, merging nested objects field-by-field. */
function mergeSettings(current: Settings, patch: SettingsPatch): Settings {
  return {
    theme: patch.theme ?? current.theme,
    wallpaper: patch.wallpaper !== undefined ? patch.wallpaper : current.wallpaper,
    location: { ...current.location, ...patch.location },
    intervals: { ...current.intervals, ...patch.intervals },
    gateway: { ...current.gateway, ...patch.gateway },
  };
}

/**
 * Disk-backed config store. Holds the parsed document in memory after first
 * read; writes are atomic (temp file + rename) so a crash mid-write can never
 * leave a truncated config.json.
 */
export class ConfigStore {
  private readonly dir: string;
  private readonly file: string;
  private cache: PortyxConfig | null = null;

  constructor(dir: string = defaultConfigDir()) {
    this.dir = dir;
    this.file = join(dir, "config.json");
  }

  /** Read the config, falling back to defaults if missing or unparseable. */
  async read(): Promise<PortyxConfig> {
    if (this.cache) return this.cache;
    try {
      const raw = await readFile(this.file, "utf8");
      this.cache = withDefaults(JSON.parse(raw) as PersistedConfig);
    } catch {
      // Missing file or invalid JSON → start from defaults (don't crash the daemon).
      this.cache = defaultConfig();
    }
    return this.cache;
  }

  /** Persist a full config document atomically and refresh the cache. */
  async write(config: PortyxConfig): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    // Unique temp name so two concurrent writes never share (and clobber) one
    // temp file before their renames; rename is atomic, last writer wins.
    const tmp = `${this.file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await writeFile(tmp, `${JSON.stringify(config, null, 2)}\n`, "utf8");
    await rename(tmp, this.file);
    this.cache = config;
  }

  /** Merge a validated settings patch and persist, returning the new config. */
  async patchSettings(patch: SettingsPatch): Promise<PortyxConfig> {
    const current = await this.read();
    const next: PortyxConfig = {
      ...current,
      settings: mergeSettings(current.settings, patch),
    };
    await this.write(next);
    return next;
  }
}
