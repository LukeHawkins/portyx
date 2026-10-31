import {
  HISTORY_KINDS,
  HISTORY_VALUE_MAX,
  type HistoryKind,
  type HistoryRecord,
  isHttpUrl,
} from "@shared";
import { ValidationError } from "./config-validation";

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Validate a `POST /api/history` body (untrusted). Strict: unknown keys 400.
 * `shortcutIds` are the ids in the current config; a shortcut record must match one.
 * Error messages never echo the `value`.
 */
export function validateHistoryRecord(
  body: unknown,
  shortcutIds: ReadonlySet<string>,
): HistoryRecord {
  if (!isObject(body)) throw new ValidationError("body must be a JSON object");
  for (const key of Object.keys(body)) {
    if (key !== "kind" && key !== "value")
      throw new ValidationError(`unknown history field: ${key}`);
  }
  const kind = body.kind;
  if (typeof kind !== "string" || !HISTORY_KINDS.includes(kind as HistoryKind)) {
    throw new ValidationError("kind must be one of shortcut, url, search");
  }
  const value = body.value;
  if (typeof value !== "string" || value === "") {
    throw new ValidationError("value must be a non-empty string");
  }
  if (value.length > HISTORY_VALUE_MAX) {
    throw new ValidationError(`value must be at most ${HISTORY_VALUE_MAX} characters`);
  }
  switch (kind as HistoryKind) {
    case "url":
      if (!isHttpUrl(value)) throw new ValidationError("value must be a valid http or https URL");
      return { kind: "url", value };
    case "search": {
      const text = value.trim().replace(/\s+/g, " ");
      if (text === "") throw new ValidationError("value must be a non-empty string");
      return { kind: "search", value: text };
    }
    case "shortcut":
      if (!shortcutIds.has(value))
        throw new ValidationError("value must be an existing shortcut id");
      return { kind: "shortcut", value };
  }
}
