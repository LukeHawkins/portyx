import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, rename, rm, writeFile } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import {
  checkBackgroundPatch,
  DEFAULT_BACKGROUND,
  DEFAULT_LIGHT_GRADIENT,
  DEFAULT_TAB_PRIORITY,
  type HealthWarning,
  HIDEABLE_TILES,
  type HideableTile,
  normalizeTabPriority,
  type PortyxConfig,
  type ServicePin,
  type Settings,
  type SettingsPatch,
  type Shortcut,
  type ShortcutKind,
  WIDGET_ID_PATTERN,
  WIDGETS_MAX,
} from "@shared";
import { HTTPException } from "hono/http-exception";
import { LOCATION_AUTO_DEFAULT } from "./geo-detect";
import { createMutex, type Mutex } from "./mutex";

/** Called after a settings change is persisted, with the settings before and after. */
export type SettingsListener = (prev: Settings, next: Settings) => void | Promise<void>;

/** Validated input for pinning a service — the route assembles the `ServicePin`. */
export interface ServicePinInput {
  port: number;
  name?: string;
  group?: string;
}

/** Validated patch for an existing pin — at least one field will be present. */
export interface ServicePatchInput {
  name?: string | null;
  group?: string | null;
}

/** Validated input for adding a shortcut — the route assembles the `Shortcut` (id). */
export interface ShortcutInput {
  kind: ShortcutKind;
  target: string;
  name?: string;
  iconUrl?: string;
  icon?: string;
  category: string;
  pinned: boolean;
}

/**
 * Validated patch for editing a shortcut. A `null` `name`/`iconUrl`/`icon` clears
 * that override (falling back to the auto-fetched value); every field is optional.
 */
export type ShortcutPatch = Partial<{
  kind: ShortcutKind;
  target: string;
  name: string | null;
  iconUrl: string | null;
  icon: string | null;
  category: string;
  pinned: boolean;
}>;

/**
 * Sensible defaults for a fresh install. Location bootstraps from the optional
 * DEFAULT_* env vars (see `.env.example`), falling back to London.
 */
function loginName(): string {
  try {
    return userInfo().username;
  } catch {
    return "";
  }
}

/** A name suffix that can follow a comma: Jr, Sr, II to IV, PhD, MD, Esq (dot optional). */
const NAME_SUFFIX = /^(jr|sr|ii|iii|iv|phd|md|esq)\.?$/i;

/**
 * The first word of the macOS full name (`id -F`), else the login name. `runFullName` is
 * injectable for tests; the default runs `/usr/bin/id -F` with a short timeout.
 */
export function resolveDisplayName(
  runFullName: () => string = () =>
    execFileSync("/usr/bin/id", ["-F"], {
      encoding: "utf8",
      timeout: 500,
      stdio: ["ignore", "pipe", "ignore"],
    }),
): string {
  try {
    const full = runFullName().trim();
    // "Last, First" (common on managed Macs, also "Van Dyke, Dick"): the given name is the first
    // word after the comma. When the part after the comma is only a suffix ("Sammy Davis, Jr.",
    // "Luke Hawkins, PhD"), the name before the comma is the full name: use its first word.
    const comma = full.indexOf(",");
    const afterComma = comma >= 0 ? full.slice(comma + 1).trim() : "";
    const suffixOnly = NAME_SUFFIX.test(afterComma);
    const given = comma >= 0 && !suffixOnly ? afterComma : full;
    const first = given.split(/\s+/)[0]?.replace(/[\p{P}\s]+$/u, "");
    if (first) return first;
  } catch {
    // No full name, no `id -F` (not macOS), or it timed out: use the login name.
  }
  return loginName();
}

let cachedDisplayName: string | null = null;

/** The fresh-install display name, resolved once per process. */
function defaultDisplayName(): string {
  cachedDisplayName ??= resolveDisplayName();
  return cachedDisplayName;
}

/** Placeholder coordinates for a fresh install (env override, else London). */
function placeholderLocation(label: string): Settings["location"] {
  return {
    lat: Number(process.env.DEFAULT_LAT) || 51.5074,
    lon: Number(process.env.DEFAULT_LON) || -0.1278,
    label,
    // Opt-in: a fresh install makes no IP lookup until the user clicks "Detect my
    // location". Auto-detect runs only when this flag is true, never by coordinates.
    auto: LOCATION_AUTO_DEFAULT,
  };
}

/**
 * Settings for a config that already exists (an older stored file or export that lacks a
 * field): the fresh-install defaults, except the two that were once different. A stored
 * file keeps the login name and the "London" place name, so an upgrade changes nothing.
 */
export function legacySettingsBase(): Settings {
  const d = defaultConfig().settings;
  return {
    ...d,
    displayName: loginName(),
    location: placeholderLocation(process.env.DEFAULT_LOCATION_LABEL || "London"),
  };
}

export function defaultConfig(): PortyxConfig {
  return {
    services: [],
    shortcuts: [],
    settings: {
      theme: "dark",
      showShortcutLabels: true,
      showClockSweep: true,
      accentColor: null,
      backupDir: null,
      displayName: defaultDisplayName(),
      // A fresh install pairs the default dark gradient with a light one. `withDefaults`
      // never adds this to a stored background: an old config keeps one gradient in both themes.
      background: { ...DEFAULT_BACKGROUND, lightGradient: DEFAULT_LIGHT_GRADIENT },
      wallpapersDir: null,
      wallpaper: null,
      // No location chosen yet: an empty label (the lat/lon are only a placeholder).
      location: placeholderLocation(process.env.DEFAULT_LOCATION_LABEL || ""),
      intervals: {
        services: 5_000,
        nowPlaying: 2_000,
        weather: 900_000,
      },
      gateway: {
        // Empty string = same-origin (SPA proxies /v1 through Vite in dev,
        // through the daemon in prod). Override in settings if using a remote gateway.
        baseUrl: "",
      },
      overlayOpacity: 1,
      searchHistory: true,
      tabPriority: [...DEFAULT_TAB_PRIORITY],
      disabledWidgets: [],
      // A fresh install shows the welcome card once; a stored config without the field
      // belongs to an existing user (see `withDefaults`).
      onboarded: false,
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

/** The exact text `writeJsonAtomic` stores for a document. */
function serializeJson(data: unknown): string {
  return `${JSON.stringify(data, null, 2)}\n`;
}

/** Content hash used to tell the daemon's own writes from outside edits. */
function hashText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** An external `config.json` larger than this is refused (a real config is a few KB). */
const EXTERNAL_MAX_BYTES = 1024 * 1024;

/** Error codes that mean the folder cannot be written. */
const READ_ONLY_CODES = new Set(["EACCES", "EPERM", "EROFS"]);

/** The plain sentence for a data folder that cannot be written. */
export const READ_ONLY_MESSAGE = "The data folder cannot be written, so changes are not saved.";

/** True when `err` says the folder is read-only or not permitted. */
export function isReadOnlyError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" && READ_ONLY_CODES.has(code);
}

/** The plain sentence for a config document above `EXTERNAL_MAX_BYTES`. */
export const CONFIG_TOO_LARGE_MESSAGE =
  "The config is larger than 1 MB, so it is not saved. Remove some shortcuts or long targets.";

/**
 * Thrown by a write when the serialised config is above `EXTERNAL_MAX_BYTES` (the watcher
 * would refuse the daemon's own file). Every route answers 413 `{ error, code: "config_too_large" }`.
 */
export class ConfigTooLargeError extends HTTPException {
  constructor() {
    super(413, {
      message: CONFIG_TOO_LARGE_MESSAGE,
      res: new Response(
        JSON.stringify({ error: CONFIG_TOO_LARGE_MESSAGE, code: "config_too_large" }),
        { status: 413, headers: { "Content-Type": "application/json" } },
      ),
    });
  }
}

/**
 * Thrown by a write when the data folder cannot be written. It is an `HTTPException`, so
 * every route answers 503 `{ error, code: "read_only" }` with no per-route code.
 */
export class DataFolderReadOnlyError extends HTTPException {
  constructor() {
    super(503, {
      message: READ_ONLY_MESSAGE,
      res: new Response(JSON.stringify({ error: READ_ONLY_MESSAGE, code: "read_only" }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      }),
    });
  }
}

/**
 * Prove that `dir` exists (creating it if needed) and accepts a new file, by writing and
 * removing a temp file. Throws the fs error on failure.
 */
export async function probeWritableDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true, mode: DATA_DIR_MODE });
  const probe = join(dir, `.portyx-write-test.${process.pid}.${randomUUID()}.tmp`);
  try {
    await writeFile(probe, "", { mode: DATA_FILE_MODE });
  } finally {
    await rm(probe, { force: true }).catch(() => {});
  }
}

/**
 * What reading `config.json` gave: nothing there, text, a file that cannot be used (it may be
 * moved aside), or a read error that may pass (`retry`: every error except EACCES, EPERM, ELOOP, EISDIR, EOPNOTSUPP). A `retry` never moves
 * a healthy file aside and never loads defaults over it.
 */
type FileRead =
  | { kind: "missing" }
  | { kind: "text"; text: string }
  | { kind: "retry" }
  | { kind: "unusable"; why: "not a regular file" | "file too large" | "cannot be read" };

function errorCode(err: unknown): unknown {
  return (err as { code?: unknown } | null)?.code;
}

/**
 * Read errors that mean the file cannot be used: no permission, a loop, a folder or a socket.
 * Every other code (ETIMEDOUT, EBUSY, EDEADLK, EIO...) can pass on its own: it is a `retry`.
 */
const UNUSABLE_READ_CODES = new Set(["EACCES", "EPERM", "ELOOP", "EISDIR", "EOPNOTSUPP"]);

function isUnusableReadError(err: unknown): boolean {
  const code = errorCode(err);
  return typeof code === "string" && UNUSABLE_READ_CODES.has(code);
}

/**
 * Read `config.json` through ONE open handle: `O_NONBLOCK` so a FIFO cannot block the
 * daemon, then `fstat` on the handle (never a `stat` then `open`, which a swap can beat).
 * At most `EXTERNAL_MAX_BYTES + 1` bytes are read, so a file that grows after the `fstat`
 * cannot fill memory.
 */
async function readConfigFile(file: string): Promise<FileRead> {
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(file, constants.O_RDONLY | constants.O_NONBLOCK);
  } catch (err) {
    const code = errorCode(err);
    if (code === "ENOENT" || code === "ENOTDIR") return { kind: "missing" };
    if (isUnusableReadError(err)) return { kind: "unusable", why: "cannot be read" };
    return { kind: "retry" };
  }
  try {
    const info = await handle.stat();
    if (!info.isFile()) return { kind: "unusable", why: "not a regular file" };
    if (info.size > EXTERNAL_MAX_BYTES) return { kind: "unusable", why: "file too large" };
    const buffer = Buffer.alloc(EXTERNAL_MAX_BYTES + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
      if (bytesRead === 0) break;
      length += bytesRead;
    }
    if (length > EXTERNAL_MAX_BYTES) return { kind: "unusable", why: "file too large" };
    return { kind: "text", text: buffer.toString("utf8", 0, length) };
  } catch (err) {
    if (isUnusableReadError(err)) return { kind: "unusable", why: "cannot be read" };
    return { kind: "retry" };
  } finally {
    await handle.close().catch(() => {});
  }
}

/** Result of the outside-edit validator (the same rules as an import). */
export type ExternalValidator = (
  doc: unknown,
) => { ok: true; config: PortyxConfig } | { ok: false; issues: string[] };

/** Outcome of re-reading `config.json` after an outside change. */
export type ReloadResult =
  | { status: "reloaded"; config: PortyxConfig }
  | { status: "unchanged" | "missing" | "invalid" };

/**
 * Write a JSON document atomically (temp file + rename) so a crash mid-write can
 * never leave a truncated file. The temp name is unique so two concurrent writes
 * never share (and clobber) one temp file before their renames; last writer wins.
 */
export async function writeJsonAtomic(dir: string, file: string, data: unknown): Promise<void> {
  await writeFileAtomic(dir, file, serializeJson(data));
}

/** Mode of every data file the daemon writes: owner read/write only. */
export const DATA_FILE_MODE = 0o600;
/** Mode of every folder the daemon creates: owner only. */
export const DATA_DIR_MODE = 0o700;

/**
 * Write text atomically (temp file + rename). The folder is created 0700 and the temp
 * file 0600 AT CREATION (never a later chmod), so no moment exists where another user
 * can read it, even in a synced folder. The rename carries 0600 over an older, looser
 * file, so existing files tighten on their next write.
 */
export async function writeFileAtomic(dir: string, file: string, text: string): Promise<void> {
  // A folder that cannot be written throws `DataFolderReadOnlyError` (503 `read_only`) for every
  // store that writes through here: to-dos, history, the AI token, the icon cache.
  try {
    await mkdir(dir, { recursive: true, mode: DATA_DIR_MODE });
  } catch (err) {
    if (isReadOnlyError(err)) throw new DataFolderReadOnlyError();
    throw err;
  }
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    await writeFile(tmp, text, { encoding: "utf8", mode: DATA_FILE_MODE });
    await rename(tmp, file);
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => {});
    if (isReadOnlyError(err)) throw new DataFolderReadOnlyError();
    throw err;
  }
}

/** A persisted document is untrusted: any field may be missing or stale-schema. */
type PersistedConfig = {
  services?: unknown;
  shortcuts?: unknown;
  settings?: Partial<Settings>;
};

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** The minimum an outside edit needs: an object whose known sections have the right type. */
function isPlausibleConfig(v: unknown): v is PersistedConfig {
  if (!isObject(v)) return false;
  if (v.services !== undefined && !Array.isArray(v.services)) return false;
  if (v.shortcuts !== undefined && !Array.isArray(v.shortcuts)) return false;
  if (v.settings !== undefined && !isObject(v.settings)) return false;
  return true;
}

/**
 * A persisted `services` entry is trustworthy only if it has the fields every
 * monitor iterates. A hand-edited or stale-schema `config.json` can carry `null`,
 * a string, or an entry missing `port`/`id` — keeping those would feed `undefined`
 * fields into `service-monitor.ts`, so they're dropped (the daemon still boots).
 */
function isValidServicePin(v: unknown): v is ServicePin {
  if (!isObject(v)) return false;
  if (typeof v.id !== "string" || typeof v.port !== "number" || !Number.isInteger(v.port)) {
    return false;
  }
  if (typeof v.autoDiscovered !== "boolean") return false;
  if (v.name !== undefined && typeof v.name !== "string") return false;
  if (v.icon !== undefined && typeof v.icon !== "string") return false;
  if (v.group !== undefined && typeof v.group !== "string") return false;
  return true;
}

/** A persisted `shortcuts` entry is trustworthy only if it has the required fields. */
function isValidShortcut(v: unknown): v is Shortcut {
  if (!isObject(v)) return false;
  if (typeof v.id !== "string" || typeof v.target !== "string") return false;
  if (v.kind !== "url" && v.kind !== "app" && v.kind !== "utility") return false;
  if (typeof v.category !== "string" || typeof v.pinned !== "boolean") return false;
  if (v.name !== undefined && typeof v.name !== "string") return false;
  if (v.iconUrl !== undefined && typeof v.iconUrl !== "string") return false;
  if (v.icon !== undefined && typeof v.icon !== "string") return false;
  return true;
}

/**
 * Keep only the persisted `background` fields that pass the PATCH validator, so
 * a hand-edited bad id or colour falls back to the default for that field.
 */
function validBackgroundFields(value: unknown): Partial<Settings["background"]> {
  if (!isObject(value)) return {};
  const out: Partial<Settings["background"]> = {};
  for (const key of Object.keys(value)) {
    const checked = checkBackgroundPatch({ [key]: value[key] });
    // Invalid or unknown field: ignored, the default applies.
    if (checked.ok) Object.assign(out, checked.value);
  }
  return out;
}

/** The known targets of a stored list; null when it is not a list or held only unknown targets. */
function knownTabPriority(value: unknown): Settings["tabPriority"] | null {
  const list = normalizeTabPriority(value);
  if (list !== null && list.length === 0 && Array.isArray(value) && value.length > 0) return null;
  return list;
}

/**
 * The most ids `settings.disabledWidgets` may hold. The widget scan loads `WIDGETS_MAX` folders,
 * but more folders can sit on disk and load later when an earlier folder goes. Each of them stays
 * switched off, so the list has room for four times as many ids.
 */
export const DISABLED_WIDGETS_MAX = 4 * WIDGETS_MAX;

/** The valid, distinct widget ids of a stored list (at most `DISABLED_WIDGETS_MAX`); [] when it is not a list. */
function knownDisabledWidgets(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const ids = value.filter(
    (id): id is string => typeof id === "string" && WIDGET_ID_PATTERN.test(id),
  );
  return [...new Set(ids)].slice(0, DISABLED_WIDGETS_MAX);
}

/** The known, distinct tile ids of a stored list; undefined when absent or not a list (nothing hidden). */
function knownHiddenTiles(value: unknown): Settings["hiddenTiles"] {
  if (!Array.isArray(value)) return undefined;
  const ids: readonly unknown[] = HIDEABLE_TILES;
  return [
    ...new Set(value.filter((id) => typeof id === "string" && ids.includes(id))),
  ] as HideableTile[];
}

/** Layer a persisted (possibly partial / older-schema) document over defaults. */
function withDefaults(parsed: PersistedConfig): PortyxConfig {
  const d = defaultConfig();
  d.settings = legacySettingsBase();
  const s: Partial<Settings> = parsed.settings ?? {};
  return {
    // Drop malformed elements rather than the whole array: one bad hand-edit
    // shouldn't wipe every pin, and a `null`/partial entry must never reach a monitor.
    services: Array.isArray(parsed.services)
      ? parsed.services.filter(isValidServicePin)
      : d.services,
    shortcuts: Array.isArray(parsed.shortcuts)
      ? parsed.shortcuts.filter(isValidShortcut)
      : d.shortcuts,
    settings: {
      theme: s.theme ?? d.settings.theme,
      showShortcutLabels:
        typeof s.showShortcutLabels === "boolean"
          ? s.showShortcutLabels
          : d.settings.showShortcutLabels,
      showClockSweep:
        typeof s.showClockSweep === "boolean" ? s.showClockSweep : d.settings.showClockSweep,
      accentColor: s.accentColor !== undefined ? s.accentColor : d.settings.accentColor,
      backupDir: s.backupDir !== undefined ? s.backupDir : d.settings.backupDir,
      displayName: s.displayName ?? d.settings.displayName,
      // Old configs have no `background`: keep the user's look (their wallpaper)
      // when one was set, otherwise start on the default gradient.
      background: {
        ...DEFAULT_BACKGROUND,
        ...(s.background === undefined && s.wallpaper != null ? { mode: "image" as const } : {}),
        ...validBackgroundFields(s.background),
      },
      wallpapersDir: s.wallpapersDir !== undefined ? s.wallpapersDir : d.settings.wallpapersDir,
      wallpaper: s.wallpaper !== undefined ? s.wallpaper : d.settings.wallpaper,
      // A stored location without an explicit `auto: true` stays manual: only a
      // brand-new config gets the default auto-detect, so an upgrade never replaces
      // a location the user set by hand.
      location: s.location
        ? { ...d.settings.location, ...s.location, auto: s.location.auto === true }
        : d.settings.location,
      intervals: { ...d.settings.intervals, ...s.intervals },
      gateway: { ...d.settings.gateway, ...s.gateway },
      overlayOpacity: s.overlayOpacity ?? d.settings.overlayOpacity,
      searchHistory:
        typeof s.searchHistory === "boolean" ? s.searchHistory : d.settings.searchHistory,
      // A non-empty list of only unknown targets falls back to the default (an empty list is kept).
      tabPriority: knownTabPriority(s.tabPriority) ?? d.settings.tabPriority,
      // Keep the valid, distinct ids of a stored list; an older config has none.
      disabledWidgets: knownDisabledWidgets(s.disabledWidgets),
      // A stored config without the field belongs to an existing user: no welcome card.
      onboarded: typeof s.onboarded === "boolean" ? s.onboarded : true,
      // Absent stays absent: it means nothing hidden, and no default is written into old configs.
      ...(Array.isArray(s.hiddenTiles) ? { hiddenTiles: knownHiddenTiles(s.hiddenTiles) } : {}),
      // Absent stays absent: the update check is on.
      ...(typeof s.updateCheck === "boolean" ? { updateCheck: s.updateCheck } : {}),
      ...(typeof s.dismissedUpdate === "string" && /^[0-9A-Za-z.+-]{1,40}$/.test(s.dismissedUpdate)
        ? { dismissedUpdate: s.dismissedUpdate }
        : {}),
    },
  };
}

/** Apply a validated settings patch, merging nested objects field-by-field. */
export function mergeSettings(current: Settings, patch: SettingsPatch): Settings {
  return {
    theme: patch.theme ?? current.theme,
    showShortcutLabels: patch.showShortcutLabels ?? current.showShortcutLabels,
    showClockSweep: patch.showClockSweep ?? current.showClockSweep,
    accentColor: patch.accentColor !== undefined ? patch.accentColor : current.accentColor,
    backupDir: patch.backupDir !== undefined ? patch.backupDir : current.backupDir,
    displayName: patch.displayName !== undefined ? patch.displayName : current.displayName,
    background: { ...current.background, ...patch.background },
    wallpapersDir: patch.wallpapersDir !== undefined ? patch.wallpapersDir : current.wallpapersDir,
    wallpaper: patch.wallpaper !== undefined ? patch.wallpaper : current.wallpaper,
    location: { ...current.location, ...patch.location },
    intervals: { ...current.intervals, ...patch.intervals },
    gateway: { ...current.gateway, ...patch.gateway },
    overlayOpacity: patch.overlayOpacity ?? current.overlayOpacity,
    searchHistory: patch.searchHistory ?? current.searchHistory,
    tabPriority: patch.tabPriority ? [...patch.tabPriority] : current.tabPriority,
    disabledWidgets: patch.disabledWidgets
      ? [...patch.disabledWidgets]
      : (current.disabledWidgets ?? []),
    onboarded: patch.onboarded ?? current.onboarded,
    // Absent stays absent: it means nothing hidden.
    ...(patch.hiddenTiles
      ? { hiddenTiles: [...patch.hiddenTiles] }
      : current.hiddenTiles
        ? { hiddenTiles: current.hiddenTiles }
        : {}),
    // Absent stays absent: the update check is on.
    ...((patch.updateCheck ?? current.updateCheck) !== undefined
      ? { updateCheck: patch.updateCheck ?? current.updateCheck }
      : {}),
    ...((patch.dismissedUpdate ?? current.dismissedUpdate) !== undefined
      ? { dismissedUpdate: patch.dismissedUpdate ?? current.dismissedUpdate }
      : {}),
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
  // Serializes every mutator's read-modify-write so two concurrent route calls
  // (e.g. add a shortcut + patch settings) can't last-writer-wins the document.
  private readonly mutate: Mutex = createMutex();
  // Post-write observers (the backup service). Fire-and-forget: they can never block or fail a write.
  private readonly listeners = new Set<(config: PortyxConfig) => void>();
  private readonly settingsListeners: SettingsListener[] = [];
  // Hash of the file content the store last wrote, read, or loaded. An outside edit differs.
  private lastHash: string | null = null;
  // Hash of the last outside edit that was refused, so one bad save logs once.
  private lastInvalidHash: string | null = null;
  private loading: Promise<PortyxConfig> | null = null;
  private externalValidator: ExternalValidator | null = null;
  // Health warnings: cleared by the next successful write.
  private recovered: HealthWarning | null = null;
  private readOnly = false;
  // A bad config.json could not be moved aside: no write may replace it until it is.
  private corruptPending = false;
  // A refused hand or AI edit: the warning, and whether the edit still sits in `config.json`.
  // The next write moves it aside as `config.json.rejected-<UTC timestamp>` first.
  private rejected: HealthWarning | null = null;
  private rejectedPending = false;

  constructor(dir: string = defaultConfigDir()) {
    this.dir = dir;
    this.file = join(dir, "config.json");
  }

  /** The folder that holds `config.json`. */
  get directory(): string {
    return this.dir;
  }

  /** Problems the user must know about (empty when none). */
  get warnings(): HealthWarning[] {
    const out: HealthWarning[] = [];
    if (this.recovered) out.push(this.recovered);
    if (this.rejected) out.push(this.rejected);
    if (this.readOnly) out.push({ code: "config_read_only", message: READ_ONLY_MESSAGE });
    return out;
  }

  /**
   * The warnings for the health route. Loads the config first. When the folder was read-only,
   * it probes once (only then, so a normal request costs nothing) and clears
   * `config_read_only` if the folder is writable again.
   */
  async healthWarnings(): Promise<HealthWarning[]> {
    await this.read();
    if (this.readOnly) {
      try {
        await probeWritableDir(this.dir);
        this.setReadOnly(false);
      } catch {
        // Still not writable: the warning stays.
      }
    }
    return this.warnings;
  }

  /**
   * Set the validator for outside edits of `config.json`. The route layer owns the rules
   * (the import rules), so it registers them here; services never import routes.
   */
  setExternalValidator(validator: ExternalValidator): void {
    this.externalValidator = validator;
  }

  /**
   * Read the config. A missing file gives defaults. A file that is corrupt, truncated, the
   * wrong shape or not a regular file is moved aside (never deleted), defaults load, and a
   * `config_recovered` warning is recorded. The folder is checked for write access once.
   */
  async read(): Promise<PortyxConfig> {
    if (this.cache) return this.cache;
    this.loading ??= this.loadInitial().finally(() => {
      this.loading = null;
    });
    return this.loading;
  }

  private async loadInitial(): Promise<PortyxConfig> {
    let result = await readConfigFile(this.file);
    // A read error that may pass (EMFILE, EIO) is retried, never treated as a bad file.
    for (let attempt = 0; result.kind === "retry" && attempt < 3; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
      result = await readConfigFile(this.file);
    }
    // Still failing: refuse to load. The healthy file stays in place and the next read retries.
    if (result.kind === "retry") throw new Error("config.json could not be read right now");
    let config: PortyxConfig | null = null;
    let problem: string | null = null;
    if (result.kind === "text") {
      try {
        const parsed: unknown = JSON.parse(result.text);
        if (isPlausibleConfig(parsed)) {
          config = withDefaults(parsed);
          const hash = hashText(result.text);
          // The same rules as a live edit: an edit made while the daemon was stopped is checked too.
          const checked = this.externalValidator ? this.externalValidator(parsed) : null;
          if (checked && !checked.ok) {
            // Refused like a live edit: defaults run, the file stays until a write moves it aside.
            config = null;
            this.refuseExternal(hash, checked.issues[0] ?? "invalid values");
          } else {
            this.lastHash = hash;
            if (checked?.ok) config = checked.config;
          }
        } else {
          problem = "unexpected shape";
        }
      } catch {
        problem = "invalid JSON";
      }
    } else if (result.kind === "unusable") {
      problem = result.why;
    }
    if (problem !== null) await this.recover(problem);
    try {
      await probeWritableDir(this.dir);
    } catch (err) {
      if (isReadOnlyError(err)) this.setReadOnly(true);
    }
    this.cache ??= config ?? defaultConfig();
    return this.cache;
  }

  /** Move a bad `config.json` aside and record the warning. Never deletes it. */
  private async recover(why: string): Promise<void> {
    const name = await this.moveAside("corrupt");
    if (name === "") return;
    if (name === null) {
      this.corruptPending = true;
      this.recovered = {
        code: "config_recovered",
        message: `config.json could not be read (${why}) and could not be moved aside. It was left in place and changes are not saved.`,
      };
      console.error(
        `config.json is unusable (${why}) and could not be moved aside, so changes are not saved`,
      );
      return;
    }
    this.recovered = {
      code: "config_recovered",
      message: `config.json could not be read (${why}). It was kept as ${name} and Portyx started with defaults.`,
      file: name,
    };
    console.error(`config.json is unusable (${why}): kept as ${name}, started with defaults`);
  }

  /** Rename `config.json` to `config.json.<kind>-<UTC timestamp>`. Null when that fails. */
  private async moveAside(kind: "corrupt" | "rejected"): Promise<string | null> {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    try {
      for (let n = 0; n < 1000; n++) {
        const name = `config.json.${kind}-${stamp}${n === 0 ? "" : `-${n}`}`;
        const target = join(this.dir, name);
        // Never take a name that exists: a rename would silently replace that file.
        const exists = await lstat(target).then(
          () => true,
          () => false,
        );
        if (exists) continue;
        await rename(this.file, target);
        return name;
      }
    } catch (err) {
      // The file vanished meanwhile: nothing is left to protect.
      if ((err as { code?: unknown } | null)?.code === "ENOENT") return "";
    }
    return null;
  }

  private setReadOnly(on: boolean): void {
    if (on && !this.readOnly) console.error("data folder cannot be written: changes are not saved");
    this.readOnly = on;
  }

  /** Persist a full config document atomically and refresh the cache. */
  async write(config: PortyxConfig): Promise<void> {
    // The watcher refuses a file above `EXTERNAL_MAX_BYTES`, so the daemon never writes one.
    // Refuse first: the disk, the cache and any pending move-aside stay as they are.
    const text = serializeJson(config);
    if (Buffer.byteLength(text, "utf8") > EXTERNAL_MAX_BYTES) throw new ConfigTooLargeError();
    if (this.corruptPending) {
      if ((await this.moveAside("corrupt")) === null) {
        this.setReadOnly(true);
        throw new DataFolderReadOnlyError();
      }
      this.corruptPending = false;
    }
    // An edit saved after the last daemon write but before the watcher reloaded it would be
    // replaced by this write. A `write()` takes a whole document built from the old cache, so the
    // edit cannot be rebased: keep it aside and warn (also for a valid edit).
    if (!this.rejectedPending) await this.guardUnseenEdit();
    // A refused edit still sits in `config.json`: keep it before this write replaces it.
    let keptRejected = false;
    if (this.rejectedPending) {
      const name = await this.moveAside("rejected");
      if (name === null) {
        this.setReadOnly(true);
        throw new DataFolderReadOnlyError();
      }
      this.rejectedPending = false;
      if (name !== "" && this.rejected) {
        keptRejected = true;
        this.rejected = {
          ...this.rejected,
          message: `${this.rejected.message} Your edit was kept as ${name}.`,
          file: name,
        };
      }
    }
    try {
      await writeFileAtomic(this.dir, this.file, text);
    } catch (err) {
      if (err instanceof DataFolderReadOnlyError || isReadOnlyError(err)) {
        this.setReadOnly(true);
        throw new DataFolderReadOnlyError();
      }
      throw err;
    }
    // After a move-aside the warning stays (with `file`) so the user can find the kept edit;
    // the next successful write clears it.
    if (!keptRejected) this.rejected = null;
    // Remember what this write put on disk (only now that it did), so the watcher ignores it.
    this.lastHash = hashText(text);
    this.cache = config;
    this.recovered = null;
    // The file now holds this write: a later save of an earlier refused edit is a new edit.
    this.lastInvalidHash = null;
    this.setReadOnly(false);
    this.notifyWrite(config);
  }

  /** Flag an on-disk edit the store has not processed yet, so the next move-aside keeps it. */
  private async guardUnseenEdit(): Promise<void> {
    const result = await readConfigFile(this.file);
    if (result.kind === "unusable") {
      if (result.why !== "not a regular file") this.refuseExternal(null, result.why);
      return;
    }
    // A read error that may pass ("retry") never moves a healthy file aside.
    if (result.kind !== "text") return;
    if (hashText(result.text) === this.lastHash) return;
    this.refuseExternal(
      hashText(result.text),
      "it was saved while Portyx was writing, so it was not loaded",
    );
  }

  private notifyWrite(config: PortyxConfig): void {
    for (const listener of this.listeners) {
      try {
        listener(config);
      } catch {
        // An observer failure must never fail a config write.
      }
    }
  }

  /**
   * Re-read `config.json` after the file watcher saw a change. The file may have been edited by
   * hand or by an AI agent, so it is untrusted: a change the daemon made itself (same content
   * hash) is ignored; invalid JSON or an invalid shape keeps the in-memory config and never
   * touches the file. A valid change goes through `withDefaults`, then reaches the write and
   * settings observers exactly like a normal write (so backup sees it). Runs in the store mutex.
   */
  reloadFromDisk(): Promise<ReloadResult> {
    return this.mutate(async (): Promise<ReloadResult> => {
      const result = await readConfigFile(this.file);
      if (result.kind === "missing") {
        this.rejectedPending = false;
        return { status: "missing" };
      }
      // A read error that may pass: keep everything as it is, the next file event retries.
      if (result.kind === "retry") return { status: "unchanged" };
      if (result.kind === "unusable") {
        if (result.why === "not a regular file") return { status: "missing" };
        return this.refuseExternal(null, result.why);
      }
      const raw = result.text;
      const hash = hashText(raw);
      if (hash === this.lastHash) {
        // The file holds what the daemon wrote: a refused edit was undone by hand.
        if (this.rejectedPending) {
          this.rejected = null;
          this.rejectedPending = false;
        }
        return { status: "unchanged" };
      }
      if (hash === this.lastInvalidHash) return { status: "invalid" };
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return this.refuseExternal(hash, "invalid JSON");
      }
      if (!isPlausibleConfig(parsed)) return this.refuseExternal(hash, "invalid shape");
      let next: PortyxConfig;
      if (this.externalValidator) {
        const checked = this.externalValidator(parsed);
        if (!checked.ok) {
          return this.refuseExternal(hash, checked.issues[0] ?? "invalid values");
        }
        next = checked.config;
      } else {
        next = withDefaults(parsed);
      }
      const prev = this.cache ?? defaultConfig();
      this.lastHash = hash;
      this.lastInvalidHash = null;
      this.rejected = null;
      this.rejectedPending = false;
      this.cache = next;
      this.notifyWrite(next);
      await this.notifySettings(prev.settings, next.settings);
      return { status: "reloaded", config: next };
    });
  }

  /**
   * Refuse an outside edit: log one line (never the file content), keep the current config,
   * and record a `config_edit_ignored` warning that names the first problem. The edit stays
   * in `config.json` until the next write moves it aside as `config.json.rejected-<stamp>`.
   */
  private refuseExternal(hash: string | null, why: string): ReloadResult {
    this.lastInvalidHash = hash;
    this.rejectedPending = true;
    this.rejected = {
      code: "config_edit_ignored",
      message: `An edit of config.json was ignored: ${why}. Portyx kept the settings it had.`,
    };
    console.error(`config.json changed outside the daemon but was ignored (${why})`);
    return { status: "invalid" };
  }

  /** Observe every persisted config. Returns an unsubscribe function. */
  onWrite(listener: (config: PortyxConfig) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Replace the whole document (import / restore) inside the store mutex. `build`
   * sees the current config and returns the replacement, or `null` to refuse; the
   * check and the write are one step, so a concurrent mutation is never overwritten.
   * Resolves to the new config, or `null` when refused.
   */
  replaceWith(build: (current: PortyxConfig) => PortyxConfig | null): Promise<PortyxConfig | null> {
    return this.mutate(async () => {
      const current = await this.read();
      const next = build(current);
      if (next === null) return null;
      await this.write(next);
      // Import and restore change settings too (e.g. searchHistory off clears the history).
      await this.notifySettings(current.settings, next.settings);
      return next;
    });
  }

  /** Run the settings listeners. A listener error is logged, never thrown: the write is done. */
  private async notifySettings(prev: Settings, next: Settings): Promise<void> {
    for (const listener of this.settingsListeners) {
      try {
        await listener(prev, next);
      } catch (err) {
        console.error("settings listener failed:", err instanceof Error ? err.message : "error");
      }
    }
  }

  /**
   * Register a listener run after every settings change is persisted (before the
   * patch resolves), with the old and new settings. No polling.
   */
  onSettingsChange(listener: SettingsListener): void {
    this.settingsListeners.push(listener);
  }

  /** Merge a validated settings patch and persist, returning the new config. */
  patchSettings(patch: SettingsPatch): Promise<PortyxConfig> {
    return this.mutate(async () => {
      const current = await this.read();
      const next: PortyxConfig = {
        ...current,
        settings: mergeSettings(current.settings, patch),
      };
      await this.write(next);
      await this.notifySettings(current.settings, next.settings);
      return next;
    });
  }

  /**
   * Pin a service by port (or update the name override if a pin for that port
   * already exists — port is a service's identity, so pins are unique per port).
   * A name is only set when supplied: re-pinning without one keeps the existing
   * override rather than wiping it (clearing is `patchService(port, { name: null })`).
   */
  upsertService(input: ServicePinInput): Promise<PortyxConfig> {
    return this.mutate(async () => {
      const current = await this.read();
      const exists = current.services.some((s) => s.port === input.port);
      const services: ServicePin[] = exists
        ? current.services.map((s) =>
            s.port === input.port
              ? {
                  ...s,
                  name: input.name ?? s.name,
                  ...(input.group !== undefined ? { group: input.group || undefined } : {}),
                }
              : s,
          )
        : [
            ...current.services,
            {
              id: randomUUID(),
              port: input.port,
              name: input.name,
              group: input.group,
              autoDiscovered: false,
            },
          ];
      const next: PortyxConfig = { ...current, services };
      await this.write(next);
      return next;
    });
  }

  /**
   * Apply a patch to a pinned service's name and/or group. Returns the new config,
   * or `null` if no pin exists for that port (a 404 at the route).
   */
  patchService(port: number, patch: ServicePatchInput): Promise<PortyxConfig | null> {
    return this.mutate(async () => {
      const current = await this.read();
      if (!current.services.some((s) => s.port === port)) return null;
      const services = current.services.map((s) => {
        if (s.port !== port) return s;
        const next = { ...s };
        if ("name" in patch) next.name = patch.name ?? undefined;
        if ("group" in patch) next.group = patch.group ?? undefined;
        return next;
      });
      const next: PortyxConfig = { ...current, services };
      await this.write(next);
      return next;
    });
  }

  /** Remove the pin for `port`. Idempotent: a no-op (no write) if none exists. */
  removeService(port: number): Promise<PortyxConfig> {
    return this.mutate(async () => {
      const current = await this.read();
      const services = current.services.filter((s) => s.port !== port);
      if (services.length === current.services.length) return current;
      const next: PortyxConfig = { ...current, services };
      await this.write(next);
      return next;
    });
  }

  /** Add a shortcut (server-assigned id), returning the new config and the shortcut. */
  addShortcut(input: ShortcutInput): Promise<{ config: PortyxConfig; shortcut: Shortcut }> {
    return this.mutate(async () => {
      const current = await this.read();
      const shortcut: Shortcut = { id: randomUUID(), ...input };
      const next: PortyxConfig = { ...current, shortcuts: [...current.shortcuts, shortcut] };
      await this.write(next);
      return { config: next, shortcut };
    });
  }

  /**
   * Apply a validated patch to a shortcut by id. A `null` `name`/`iconUrl` clears
   * that override; other fields overwrite when present. Returns the new config, or
   * `null` if no shortcut has that id (a 404 at the route).
   */
  updateShortcut(id: string, patch: ShortcutPatch): Promise<PortyxConfig | null> {
    return this.mutate(async () => {
      const current = await this.read();
      if (!current.shortcuts.some((s) => s.id === id)) return null;
      const shortcuts = current.shortcuts.map((s) =>
        s.id === id ? applyShortcutPatch(s, patch) : s,
      );
      const next: PortyxConfig = { ...current, shortcuts };
      await this.write(next);
      return next;
    });
  }

  /** Remove a shortcut by id. Idempotent: a no-op (no write) if none matches. */
  removeShortcut(id: string): Promise<PortyxConfig> {
    return this.mutate(async () => {
      const current = await this.read();
      const shortcuts = current.shortcuts.filter((s) => s.id !== id);
      if (shortcuts.length === current.shortcuts.length) return current;
      const next: PortyxConfig = { ...current, shortcuts };
      await this.write(next);
      return next;
    });
  }

  /**
   * Reorder shortcuts to match the given `ids` array. IDs present in the array
   * are placed first in that order; any shortcuts not mentioned follow in their
   * current relative order. Skips the write when the order is already correct.
   */
  reorderShortcuts(ids: string[]): Promise<PortyxConfig> {
    return this.mutate(async () => {
      const current = await this.read();
      const byId = new Map(current.shortcuts.map((s) => [s.id, s]));
      const mentioned = new Set(ids.filter((id) => byId.has(id)));
      const head = ids.filter((id) => byId.has(id)).map((id) => byId.get(id)!);
      const tail = current.shortcuts.filter((s) => !mentioned.has(s.id));
      const shortcuts = [...head, ...tail];
      if (shortcuts.every((s, i) => s.id === current.shortcuts[i]?.id)) return current;
      const next: PortyxConfig = { ...current, shortcuts };
      await this.write(next);
      return next;
    });
  }

  /** Look up a shortcut by id (for launching) — undefined if none matches. */
  async findShortcut(id: string): Promise<Shortcut | undefined> {
    const current = await this.read();
    return current.shortcuts.find((s) => s.id === id);
  }
}

/** Merge a validated patch into a shortcut: `null` clears an override, else overwrite. */
function applyShortcutPatch(shortcut: Shortcut, patch: ShortcutPatch): Shortcut {
  const next: Shortcut = { ...shortcut };
  if (patch.kind !== undefined) next.kind = patch.kind;
  if (patch.target !== undefined) next.target = patch.target;
  if (patch.category !== undefined) next.category = patch.category;
  if (patch.pinned !== undefined) next.pinned = patch.pinned;
  if (patch.name !== undefined) {
    if (patch.name === null) delete next.name;
    else next.name = patch.name;
  }
  if (patch.iconUrl !== undefined) {
    if (patch.iconUrl === null) delete next.iconUrl;
    else next.iconUrl = patch.iconUrl;
  }
  if (patch.icon !== undefined) {
    if (patch.icon === null) delete next.icon;
    else next.icon = patch.icon;
  }
  return next;
}
