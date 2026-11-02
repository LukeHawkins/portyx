import { defaultConfig, mergeSettings } from "@daemon/services";
import {
  CONFIG_EXPORT_FORMAT,
  CONFIG_EXPORT_VERSION,
  normalizeTabPriority,
  type PortyxConfig,
  type ServicePin,
  type Settings,
  type Shortcut,
} from "@shared";
import { ValidationError, validateSettingsPatch } from "./config-validation";
import { validateServiceCreate } from "./service-validation";
import { validateShortcutCreate } from "./shortcut-validation";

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
] as const;
const NESTED_KEYS: Record<string, readonly string[]> = {
  location: ["lat", "lon", "label", "auto"],
  intervals: ["services", "nowPlaying", "weather"],
  accentColor: ["accent", "fg"],
  background: ["mode", "gradient", "color"],
};
const SHORTCUT_KEYS = ["kind", "target", "name", "iconUrl", "icon", "category", "pinned"] as const;
const SERVICE_KEYS = ["port", "name", "group"] as const;

function message(err: unknown): string {
  if (err instanceof ValidationError) return err.message;
  throw err;
}

function validateSettings(value: unknown, issues: string[]): Settings {
  const base = defaultConfig().settings;
  if (value === undefined) return base;
  if (!isObject(value)) {
    issues.push("config.settings must be an object");
    return base;
  }
  const known = pick(value, SETTINGS_KEYS);
  for (const [key, keys] of Object.entries(NESTED_KEYS)) {
    const nested = known[key];
    if (isObject(nested)) known[key] = pick(nested, keys);
  }
  // A backup from another version may hold a target this version lacks: keep the known ones.
  const tabs = normalizeTabPriority(known.tabPriority);
  if (tabs !== null) known.tabPriority = tabs;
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
      const input = validateShortcutCreate(pick(entry, SHORTCUT_KEYS));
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
      const input = validateServiceCreate(pick(entry, SERVICE_KEYS));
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

export type ImportResult = { ok: true; config: PortyxConfig } | { ok: false; issues: string[] };

/**
 * Validate an untrusted `ConfigExport` document into a clean `PortyxConfig`. Never
 * throws on bad input: every problem becomes an issue string. Settings missing from
 * an older export take defaults; unknown fields are dropped. The caller writes only
 * when `ok` (all-or-nothing).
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
    settings: validateSettings(doc.config.settings, issues),
  };
  return issues.length > 0 ? { ok: false, issues } : { ok: true, config };
}
