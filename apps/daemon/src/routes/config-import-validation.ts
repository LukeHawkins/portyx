import { mergeSettings } from "@daemon/services";
import { legacySettingsBase } from "@daemon/services/config-store";
import { bundleWidgetIds, RICE_FILES_MAX, riceFileLimit } from "@daemon/services/rice-bundle";
import {
  CONFIG_EXPORT_FORMAT,
  CONFIG_EXPORT_VERSION,
  DEFAULT_BACKGROUND,
  HIDEABLE_TILES,
  normalizeTabPriority,
  type PortyxConfig,
  RICE_EXPORT_MAX_BYTES,
  type RiceBundle,
  type RiceFile,
  type ServicePin,
  type Settings,
  type Shortcut,
  WIDGETS_MAX,
} from "@shared";
import {
  assertTextLength,
  INTERVAL_BOUNDS,
  ValidationError,
  validateAccentColor,
  validateSettingsPatch,
} from "./config-validation";
import { validateServiceCreate } from "./service-validation";
import { validateIconUrl, validateShortcutCreate } from "./shortcut-validation";

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Keep only `keys` from `value` (unknown fields are dropped, not rejected, on import). */
function pick(value: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of keys) if (key in value) out[key] = value[key];
  return out;
}

// `backupDir` and `wallpapersDir` are deliberately absent: those folders belong to this Mac,
// not to the file, so a value in a file is ignored (never validated). `gateway` is absent
// too: it points the AI proxy (which holds the token) at a host, and a shared file must
// never be able to redirect that.
const SETTINGS_KEYS = [
  "theme",
  "showShortcutLabels",
  "showClockSweep",
  "accentColor",
  "displayName",
  "background",
  "wallpaper",
  "location",
  "intervals",
  "overlayOpacity",
  "searchHistory",
  "tabPriority",
  "onboarded",
  "disabledWidgets",
  "hiddenTiles",
  "updateCheck",
  "dismissedUpdate",
] as const;
// A live reload reads this Mac's own `config.json`, so those three keys ARE this Mac's values:
// they are kept, and validated like a PATCH (a path trick or a non-http gateway is refused).
const LOCAL_SETTINGS_KEYS = ["backupDir", "wallpapersDir", "gateway"] as const;
const NESTED_KEYS: Record<string, readonly string[]> = {
  location: ["lat", "lon", "label", "auto"],
  intervals: ["services", "nowPlaying", "weather"],
  accentColor: ["accent", "fg"],
  background: ["mode", "gradient", "color", "lightGradient"],
  gateway: ["baseUrl"],
};
const SHORTCUT_KEYS = ["kind", "target", "name", "iconUrl", "icon", "category", "pinned"] as const;
const SERVICE_KEYS = ["port", "name", "group"] as const;

function message(err: unknown): string {
  if (err instanceof ValidationError) return err.message;
  throw err;
}

/**
 * Make an older file's values fit this version's rules where that is safe: intervals move to
 * the nearest allowed value, an invalid accent colour becomes null, unknown Tab targets drop.
 * Dangerous values are NOT touched here: the strict check after this still refuses them.
 */
function applyCompatibility(known: Record<string, unknown>): void {
  const intervals = known.intervals;
  if (isObject(intervals)) {
    for (const [key, { min, max }] of Object.entries(INTERVAL_BOUNDS)) {
      const ms = intervals[key];
      if (typeof ms === "number" && Number.isFinite(ms)) {
        intervals[key] = Math.min(max, Math.max(min, ms));
      }
    }
  }
  if ("accentColor" in known) {
    try {
      validateAccentColor(known.accentColor);
    } catch (err) {
      message(err);
      known.accentColor = null;
    }
  }
  // A location written without `auto` is a manual one (only a brand-new config detects it).
  const location = known.location;
  if (isObject(location) && !("auto" in location)) location.auto = false;
  // A file from a newer version may name a tile this version lacks: drop it, keep the known ones.
  if (Array.isArray(known.hiddenTiles)) {
    const ids: readonly unknown[] = HIDEABLE_TILES;
    known.hiddenTiles = [
      ...new Set(known.hiddenTiles.filter((id) => typeof id === "string" && ids.includes(id))),
    ];
  }
  const tabs = normalizeTabPriority(known.tabPriority);
  // A non-empty list of only unknown targets falls back to the default (an empty list is kept).
  if (tabs !== null) {
    if (tabs.length === 0 && Array.isArray(known.tabPriority) && known.tabPriority.length > 0) {
      delete known.tabPriority;
    } else {
      known.tabPriority = tabs;
    }
  }
}

function validateSettings(value: unknown, issues: string[], live: boolean): Settings {
  // A file without these fields comes from an earlier version or an existing user: it keeps
  // one gradient in both themes and never sees the welcome card.
  const base: Settings = {
    ...legacySettingsBase(),
    background: { ...DEFAULT_BACKGROUND },
    onboarded: true,
  };
  if (value === undefined) return base;
  if (!isObject(value)) {
    issues.push("config.settings must be an object");
    return base;
  }
  const known = pick(value, live ? [...SETTINGS_KEYS, ...LOCAL_SETTINGS_KEYS] : SETTINGS_KEYS);
  for (const [key, keys] of Object.entries(NESTED_KEYS)) {
    const nested = known[key];
    if (isObject(nested)) known[key] = pick(nested, keys);
  }
  // A backup from another version may break newer rules: fix what is safe to fix.
  applyCompatibility(known);
  try {
    return mergeSettings(base, validateSettingsPatch(known));
  } catch (err) {
    issues.push(`config.settings: ${message(err)}`);
    return base;
  }
}

function validateShortcuts(value: unknown, issues: string[]): Shortcut[] {
  if (!Array.isArray(value)) {
    issues.push("config.shortcuts must be an array");
    return [];
  }
  const out: Shortcut[] = [];
  const ids = new Set<string>();
  value.forEach((entry, i) => {
    const at = `config.shortcuts[${i}]`;
    if (!isObject(entry)) {
      issues.push(`${at} must be an object`);
      return;
    }
    if (typeof entry.id !== "string" || entry.id === "") {
      issues.push(`${at}.id must be a non-empty string`);
      return;
    }
    if (ids.has(entry.id)) {
      issues.push(`${at}.id is a duplicate`);
      return;
    }
    try {
      const fields = pick(entry, SHORTCUT_KEYS);
      // An older icon address that fails the current rule is dropped, the shortcut stays.
      if ("iconUrl" in fields) {
        try {
          validateIconUrl(fields.iconUrl);
        } catch (err) {
          message(err);
          delete fields.iconUrl;
        }
      }
      const input = validateShortcutCreate(fields);
      ids.add(entry.id);
      out.push({ id: entry.id, ...input });
    } catch (err) {
      issues.push(`${at}: ${message(err)}`);
    }
  });
  return out;
}

function validateServices(value: unknown, issues: string[]): ServicePin[] {
  if (!Array.isArray(value)) {
    issues.push("config.services must be an array");
    return [];
  }
  const out: ServicePin[] = [];
  const ids = new Set<string>();
  const ports = new Set<number>();
  value.forEach((entry, i) => {
    const at = `config.services[${i}]`;
    if (!isObject(entry)) {
      issues.push(`${at} must be an object`);
      return;
    }
    if (typeof entry.id !== "string" || entry.id === "") {
      issues.push(`${at}.id must be a non-empty string`);
      return;
    }
    if (typeof entry.autoDiscovered !== "boolean") {
      issues.push(`${at}.autoDiscovered must be a boolean`);
      return;
    }
    if (entry.icon !== undefined && typeof entry.icon !== "string") {
      issues.push(`${at}.icon must be a string`);
      return;
    }
    try {
      const fields = pick(entry, SERVICE_KEYS);
      for (const key of ["name", "group"] as const) {
        const text = fields[key];
        if (typeof text === "string") assertTextLength(text.trim(), `service ${key}`);
      }
      const input = validateServiceCreate(fields);
      if (ids.has(entry.id) || ports.has(input.port)) {
        issues.push(`${at} duplicates an earlier id or port`);
        return;
      }
      ids.add(entry.id);
      ports.add(input.port);
      const pin: ServicePin = {
        id: entry.id,
        port: input.port,
        autoDiscovered: entry.autoDiscovered,
      };
      if (input.name !== undefined) pin.name = input.name;
      if (input.group !== undefined) pin.group = input.group;
      if (entry.icon !== undefined) pin.icon = entry.icon;
      out.push(pin);
    } catch (err) {
      issues.push(`${at}: ${message(err)}`);
    }
  });
  return out;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** True for a WHATWG `URL.hostname` that is this Mac: localhost, 127.0.0.1, [::1]. One rule for the restore check and the AI proxy. */
export function isLoopbackHostname(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname.toLowerCase());
}

/** True for an http(s) URL whose host is this Mac (localhost, 127.0.0.1, [::1]). */
export function isLoopbackGatewayUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  return isLoopbackHostname(parsed.hostname);
}

/**
 * What a restore does with the gateway named in a backup. A backup folder can be shared or
 * synced, so a file must never repoint the AI token. The gateway is taken only when it is ""
 * (the default) or a loopback http(s) URL. Any other value is refused (`refused: true`) and
 * the restore keeps this Mac's gateway. `gateway` is null when nothing is taken.
 */
export function validateRestoredGateway(raw: unknown): {
  gateway: Settings["gateway"] | null;
  refused: boolean;
} {
  if (raw === undefined) return { gateway: null, refused: false };
  if (!isObject(raw)) return { gateway: null, refused: true };
  let baseUrl: unknown;
  try {
    baseUrl = validateSettingsPatch({ gateway: pick(raw, NESTED_KEYS.gateway ?? []) }).gateway
      ?.baseUrl;
  } catch (err) {
    message(err);
    return { gateway: null, refused: true };
  }
  if (typeof baseUrl !== "string") return { gateway: null, refused: true };
  if (baseUrl === "" || isLoopbackGatewayUrl(baseUrl))
    return { gateway: { baseUrl }, refused: false };
  return { gateway: null, refused: true };
}

/** `rice` is set only when the document carried a valid rice bundle (it may hold no files). */
export type ImportResult =
  | { ok: true; config: PortyxConfig; rice?: RiceBundle }
  | { ok: false; issues: string[] };

/** A path in an issue sentence: cut short, so a huge value is never echoed back. */
function shown(value: string): string {
  const text = value.length > 60 ? `${value.slice(0, 60)}...` : value;
  return JSON.stringify(text);
}

/**
 * Check an untrusted `rice` value before anything is written. Strict: every file path must be
 * exactly `theme.css`, `widgets/<id>/tile.tsx` or `widgets/<id>/widget.json` with a valid widget id
 * (no `..`, no absolute path, no other file), the text must be well-formed UTF-8 within the
 * per-file limit, the whole bundle within RICE_EXPORT_MAX_BYTES, and no path may repeat. One bad
 * entry refuses the whole bundle. Never throws: each problem becomes an issue sentence.
 */
export function validateRiceBundle(
  value: unknown,
): { ok: true; rice: RiceBundle } | { ok: false; issues: string[] } {
  if (!isObject(value)) return { ok: false, issues: ["rice must be an object"] };
  const issues: string[] = [];
  for (const key of Object.keys(value)) {
    if (key !== "files") issues.push(`rice has an unknown key ${shown(key)}`);
  }
  const list = value.files;
  if (!Array.isArray(list)) {
    issues.push("rice.files must be an array");
    return { ok: false, issues };
  }
  if (list.length > RICE_FILES_MAX) {
    issues.push(`rice.files holds more than ${RICE_FILES_MAX} files`);
    return { ok: false, issues };
  }

  const files: RiceFile[] = [];
  const paths = new Set<string>();
  let total = 0;
  list.forEach((entry, i) => {
    const at = `rice.files[${i}]`;
    if (!isObject(entry)) {
      issues.push(`${at} must be an object`);
      return;
    }
    for (const key of Object.keys(entry)) {
      if (key !== "path" && key !== "content")
        issues.push(`${at} has an unknown key ${shown(key)}`);
    }
    const { path, content } = entry;
    if (typeof path !== "string" || typeof content !== "string") {
      issues.push(`${at} needs a text path and a text content`);
      return;
    }
    const limit = riceFileLimit(path);
    if (limit === null) {
      issues.push(
        `${at}.path ${shown(path)} is not allowed: use theme.css, widgets/<id>/tile.tsx or widgets/<id>/widget.json`,
      );
      return;
    }
    if (paths.has(path)) {
      issues.push(`${at}.path ${shown(path)} is a duplicate`);
      return;
    }
    paths.add(path);
    // A lone surrogate does not survive UTF-8: the text would be written as a different file.
    const bytes = Buffer.from(content, "utf8");
    if (bytes.toString("utf8") !== content) {
      issues.push(`${at}.content is not valid UTF-8 text`);
      return;
    }
    if (bytes.length > limit) {
      issues.push(`${at}.content is larger than ${limit} bytes`);
      return;
    }
    total += bytes.length;
    files.push({ path, content });
  });
  if (total > RICE_EXPORT_MAX_BYTES) {
    issues.push(`rice files are larger than ${RICE_EXPORT_MAX_BYTES} bytes in total`);
  }
  if (bundleWidgetIds({ files }).length > WIDGETS_MAX) {
    issues.push(`rice holds more than ${WIDGETS_MAX} widgets`);
  }
  return issues.length > 0 ? { ok: false, issues } : { ok: true, rice: { files } };
}

/**
 * Validate an untrusted `ConfigExport` document into a clean `PortyxConfig`. Never
 * throws on bad input: every problem becomes an issue string. Settings missing from
 * an older export take defaults; unknown fields are dropped. An optional `rice` bundle is
 * checked strictly (see `validateRiceBundle`); an invalid one refuses the whole document. The
 * caller writes only when `ok` (all-or-nothing).
 */
export function validateConfigExport(doc: unknown): ImportResult {
  if (!isObject(doc)) return { ok: false, issues: ["document must be a JSON object"] };
  const issues: string[] = [];
  if (doc.format !== CONFIG_EXPORT_FORMAT) {
    issues.push(`format must be "${CONFIG_EXPORT_FORMAT}"`);
  }
  if (typeof doc.version !== "number" || !Number.isInteger(doc.version) || doc.version < 1) {
    issues.push("version must be a positive integer");
  } else if (doc.version > CONFIG_EXPORT_VERSION) {
    issues.push(
      `version ${doc.version} is newer than this daemon supports (${CONFIG_EXPORT_VERSION})`,
    );
  }
  if (issues.length > 0) return { ok: false, issues };
  if (!isObject(doc.config)) return { ok: false, issues: ["config must be an object"] };

  const config: PortyxConfig = {
    services: validateServices(doc.config.services, issues),
    shortcuts: validateShortcuts(doc.config.shortcuts, issues),
    settings: validateSettings(doc.config.settings, issues, false),
  };
  if (doc.rice !== undefined) {
    const rice = validateRiceBundle(doc.rice);
    if (!rice.ok) return { ok: false, issues: [...issues, ...rice.issues] };
    return issues.length > 0 ? { ok: false, issues } : { ok: true, config, rice: rice.rice };
  }
  return issues.length > 0 ? { ok: false, issues } : { ok: true, config };
}

/**
 * Validate the untrusted content of this Mac's own `config.json` after an outside edit (the
 * live reload). The same rules as an import, so a dangerous value is refused and an old value
 * is made to fit; the differences: there is no export wrapper, a missing `services` or
 * `shortcuts` section means empty, and `backupDir`, `wallpapersDir` and `gateway` are kept
 * (they are this Mac's own values) after the same checks as a PATCH.
 */
export function validateLiveConfig(doc: unknown): ImportResult {
  if (!isObject(doc)) return { ok: false, issues: ["config.json must be a JSON object"] };
  const issues: string[] = [];
  const config: PortyxConfig = {
    services: validateServices(doc.services ?? [], issues),
    shortcuts: validateShortcuts(doc.shortcuts ?? [], issues),
    settings: validateSettings(doc.settings, issues, true),
  };
  return issues.length > 0 ? { ok: false, issues } : { ok: true, config };
}
