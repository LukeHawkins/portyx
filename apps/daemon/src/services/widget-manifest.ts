import { REPLACEABLE_TILES, WIDGET_SLOTS, type WidgetManifest, type WidgetSlot } from "@shared";

/** The only keys `widget.json` may hold. Another key is an error, so a typo shows. */
const MANIFEST_KEYS = ["title", "icon", "slot", "replaces", "hosts"] as const;

const TITLE_MAX = 40;
const ICON_NAME = /^(si|lucide):[A-Za-z0-9-]+$/;
/**
 * A public DNS name: lower-case labels, at least two of them, and a last label that starts with
 * a letter. That last rule keeps out IPv4 addresses ("127.0.0.1"). No port, no wildcard.
 */
const HOST_NAME =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Thrown for a manifest that breaks a rule. The message is one plain sentence. */
export class ManifestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ManifestError";
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function describe(list: readonly string[]): string {
  return list.map((item) => `"${item}"`).join(", ");
}

/**
 * Check a parsed `widget.json` and return it as a `WidgetManifest`. Strict: an unknown key, a
 * wrong type or a bad value throws a `ManifestError`.
 */
export function validateManifest(raw: unknown): WidgetManifest {
  if (!isObject(raw)) throw new ManifestError("widget.json must be a JSON object");
  for (const key of Object.keys(raw)) {
    if (!(MANIFEST_KEYS as readonly string[]).includes(key)) {
      throw new ManifestError(
        `widget.json has an unknown key "${key}" (allowed keys: ${describe(MANIFEST_KEYS)})`,
      );
    }
  }

  const { title, icon, slot, replaces, hosts } = raw;
  if (typeof title !== "string" || title.trim() === "" || title.length > TITLE_MAX) {
    throw new ManifestError(`widget.json: title must be 1 to ${TITLE_MAX} characters`);
  }
  const manifest: WidgetManifest = { title };

  if (icon !== undefined) {
    if (typeof icon !== "string" || !ICON_NAME.test(icon)) {
      throw new ManifestError(
        'widget.json: icon must look like "lucide:Name" or "si:name" (letters, digits and dashes)',
      );
    }
    manifest.icon = icon;
  }

  if (slot !== undefined) {
    if (typeof slot !== "string" || !(WIDGET_SLOTS as readonly string[]).includes(slot)) {
      throw new ManifestError(`widget.json: slot must be one of ${describe(WIDGET_SLOTS)}`);
    }
    manifest.slot = slot as WidgetSlot;
  }

  if (replaces !== undefined) {
    if (
      typeof replaces !== "string" ||
      !(REPLACEABLE_TILES as readonly string[]).includes(replaces)
    ) {
      throw new ManifestError(
        `widget.json: replaces must be one of ${describe(REPLACEABLE_TILES)}`,
      );
    }
    manifest.replaces = replaces as WidgetManifest["replaces"];
  }

  if (hosts !== undefined) {
    if (!Array.isArray(hosts)) {
      throw new ManifestError("widget.json: hosts must be a list of host names");
    }
    for (const host of hosts) {
      if (typeof host !== "string" || !HOST_NAME.test(host)) {
        throw new ManifestError(
          `widget.json: hosts must hold exact lower-case host names such as "api.example.com" (no wildcard, port, path or IP address), found ${JSON.stringify(host)}`,
        );
      }
    }
    manifest.hosts = [...(hosts as string[])];
  }

  return manifest;
}
