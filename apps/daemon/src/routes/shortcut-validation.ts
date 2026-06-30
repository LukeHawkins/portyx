import type { ShortcutInput, ShortcutPatch } from "@daemon/services";
import { LaunchError, launchArgs } from "@daemon/services";
import type { ShortcutKind } from "@shared";
import { ValidationError } from "./config-validation";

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

/** A non-empty, trimmed string (used for target, category). */
function validateNonEmpty(field: string, value: unknown): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ValidationError(`${field} must be a non-empty string`);
  }
  return value.trim();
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
        target = validateNonEmpty("target", body.target);
        break;
      case "name":
        name = validateNonEmpty("name", body.name);
        break;
      case "iconUrl":
        iconUrl = validateNonEmpty("iconUrl", body.iconUrl);
        break;
      case "icon":
        icon = validateNonEmpty("icon", body.icon);
        break;
      case "category":
        category = validateNonEmpty("category", body.category);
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
        patch.target = validateNonEmpty("target", body.target);
        break;
      case "category":
        patch.category = validateNonEmpty("category", body.category);
        break;
      case "pinned":
        if (typeof body.pinned !== "boolean") throw new ValidationError("pinned must be a boolean");
        patch.pinned = body.pinned;
        break;
      case "name":
        patch.name = body.name === null ? null : validateNonEmpty("name", body.name);
        break;
      case "iconUrl":
        patch.iconUrl = body.iconUrl === null ? null : validateNonEmpty("iconUrl", body.iconUrl);
        break;
      case "icon":
        patch.icon = body.icon === null ? null : validateNonEmpty("icon", body.icon);
        break;
      default:
        throw new ValidationError(`unknown shortcut field: ${key}`);
    }
  }

  if (Object.keys(patch).length === 0) throw new ValidationError("patch must change a field");
  return patch;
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
