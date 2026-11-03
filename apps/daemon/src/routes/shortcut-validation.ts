import type { ShortcutInput, ShortcutPatch } from "@daemon/services";
import { LaunchError, launchArgs } from "@daemon/services";
import type { ShortcutKind } from "@shared";
import { assertTextLength, ValidationError } from "./config-validation";

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Default category for a shortcut added without one (matches the UI's catch-all group). */
const DEFAULT_CATEGORY = "General";

function validateKind(value: unknown): ShortcutKind {
  if (value !== "url" && value !== "app" && value !== "utility") {
    throw new ValidationError("kind must be 'url', 'app', or 'utility'");
  }
  return value;
}

/** Longest `target` or `iconUrl` the daemon accepts. */
const URL_MAX = 2048;

/** A non-empty, trimmed string of at most `URL_MAX` characters (target, iconUrl). */
function validateLong(field: string, value: unknown): string {
  const text = validateNonEmpty(field, value);
  if (text.length > URL_MAX) {
    throw new ValidationError(`${field} must be at most ${URL_MAX} characters`);
  }
  return text;
}

/** The daemon's own icon path (`/api/shortcuts/icons/<hash>`): the view's icon, not an override. */
function isDaemonIconPath(value: unknown): boolean {
  return typeof value === "string" && value.trim().startsWith("/api/shortcuts/icons/");
}

/** A non-empty, trimmed string (used for target, category). */
function validateNonEmpty(field: string, value: unknown): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ValidationError(`${field} must be a non-empty string`);
  }
  return value.trim();
}

/** A non-empty, trimmed label of at most `TEXT_MAX` characters (name, category). */
function validateLabel(field: string, value: unknown): string {
  return assertTextLength(validateNonEmpty(field, value), field);
}

/** `icon` names a bundled glyph: `si:<slug>` (Simple Icons) or `lucide:<name>`. */
const ICON_NAME = /^(si|lucide):[A-Za-z0-9-]+$/;

function validateIconName(value: unknown): string {
  const icon = validateNonEmpty("icon", value);
  if (!ICON_NAME.test(icon)) {
    throw new ValidationError("icon must look like 'si:name' or 'lucide:name'");
  }
  return icon;
}

/** `iconUrl` must be an http(s) URL (the daemon fetches it, so no other scheme). */
export function validateIconUrl(value: unknown): string {
  const raw = validateLong("iconUrl", value);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ValidationError("iconUrl must be a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ValidationError("iconUrl must be an http or https URL");
  }
  return raw;
}

/**
 * Validate a target against its kind by reusing the launcher's own validation —
 * single-sourcing what counts as launchable (http/https URL, sane app name).
 */
function validateTarget(kind: ShortcutKind, target: string): string {
  try {
    launchArgs(kind, target);
  } catch (err) {
    if (err instanceof LaunchError) throw new ValidationError(err.message);
    throw err;
  }
  return target;
}

/**
 * Validate a `POST /api/shortcuts` body: `kind` + `target` required, the target
 * checked against its kind; `name`/`iconUrl` optional overrides; `category`
 * defaults, `pinned` defaults to false. Strict — unknown keys 400.
 */
export function validateShortcutCreate(body: unknown): ShortcutInput {
  if (!isObject(body)) throw new ValidationError("body must be a JSON object");

  let kind: ShortcutKind | undefined;
  let target: string | undefined;
  let name: string | undefined;
  let iconUrl: string | undefined;
  let icon: string | undefined;
  let category = DEFAULT_CATEGORY;
  let pinned = false;

  for (const key of Object.keys(body)) {
    switch (key) {
      case "kind":
        kind = validateKind(body.kind);
        break;
      case "target":
        target = validateLong("target", body.target);
        break;
      case "name":
        name = validateLabel("name", body.name);
        break;
      case "iconUrl":
        iconUrl = validateIconUrl(body.iconUrl);
        break;
      case "icon":
        icon = validateIconName(body.icon);
        break;
      case "category":
        category = validateLabel("category", body.category);
        break;
      case "pinned":
        if (typeof body.pinned !== "boolean") throw new ValidationError("pinned must be a boolean");
        pinned = body.pinned;
        break;
      default:
        throw new ValidationError(`unknown shortcut field: ${key}`);
    }
  }

  if (kind === undefined) throw new ValidationError("kind is required");
  if (target === undefined) throw new ValidationError("target is required");
  // Utility shortcuts store the utilityId in `target`; URL/app targets need launch validation.
  if (kind !== "utility") validateTarget(kind, target);

  const input: ShortcutInput = { kind, target, category, pinned };
  if (name !== undefined) input.name = name;
  if (iconUrl !== undefined) input.iconUrl = iconUrl;
  if (icon !== undefined) input.icon = icon;
  return input;
}

/**
 * Validate a `PATCH /api/shortcuts/:id` body: any subset of the editable fields.
 * `name`/`iconUrl` accept `null` to clear the override. Requires at least one
 * known field; rejects unknown keys. Target format is enforced strictly at create
 * and at launch (a patch may set `target` without `kind`, so it's checked there).
 */
export function validateShortcutPatch(body: unknown): ShortcutPatch {
  if (!isObject(body)) throw new ValidationError("body must be a JSON object");
  const patch: ShortcutPatch = {};

  for (const key of Object.keys(body)) {
    switch (key) {
      case "kind":
        patch.kind = validateKind(body.kind);
        break;
      case "target":
        patch.target = validateLong("target", body.target);
        break;
      case "category":
        patch.category = validateLabel("category", body.category);
        break;
      case "pinned":
        if (typeof body.pinned !== "boolean") throw new ValidationError("pinned must be a boolean");
        patch.pinned = body.pinned;
        break;
      case "name":
        patch.name = body.name === null ? null : validateLabel("name", body.name);
        break;
      case "iconUrl":
        // The web form may send back the icon the daemon showed: that is no override, so drop it.
        if (isDaemonIconPath(body.iconUrl)) break;
        patch.iconUrl = body.iconUrl === null ? null : validateIconUrl(body.iconUrl);
        break;
      case "icon":
        patch.icon = body.icon === null ? null : validateIconName(body.icon);
        break;
      default:
        throw new ValidationError(`unknown shortcut field: ${key}`);
    }
  }

  if (Object.keys(patch).length === 0) throw new ValidationError("patch must change a field");
  // With `kind` in the patch the target is fully checkable here; otherwise the route
  // calls `checkPatchTarget` with the stored kind. Without a kind, still refuse the
  // script-bearing schemes outright.
  if (patch.target !== undefined) {
    if (patch.kind !== undefined) {
      if (patch.kind !== "utility") validateTarget(patch.kind, patch.target);
    } else if (/^\s*(javascript|data|vbscript):/i.test(patch.target)) {
      throw new ValidationError("only http and https URLs can be launched");
    }
  }
  return patch;
}

/**
 * Apply the create-time target rule to a patch, given the shortcut's stored kind and
 * target. Checks the effective pair whenever the patch changes `kind` or `target`.
 */
export function checkPatchTarget(
  patch: ShortcutPatch,
  current: { kind: ShortcutKind; target: string },
): void {
  if (patch.kind === undefined && patch.target === undefined) return;
  const kind = patch.kind ?? current.kind;
  if (kind === "utility") return;
  validateTarget(kind, patch.target ?? current.target);
}

/** Validate a `PUT /api/shortcuts/order` body: `{ ids: string[] }`. */
export function validateShortcutOrder(body: unknown): string[] {
  if (!isObject(body)) throw new ValidationError("body must be a JSON object");
  const { ids } = body as Record<string, unknown>;
  if (!Array.isArray(ids)) throw new ValidationError("ids must be an array");
  for (const id of ids) {
    if (typeof id !== "string" || id.length === 0)
      throw new ValidationError("each id must be a non-empty string");
  }
  return ids as string[];
}
