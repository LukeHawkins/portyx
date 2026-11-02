import type { ServicePatchInput, ServicePinInput } from "@daemon/services";
import { assertTextLength, ValidationError } from "./config-validation";

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Validate a port: an integer in the TCP range. Used for both body and URL param. */
export function validatePort(value: unknown): number {
  const port = typeof value === "string" ? Number(value) : value;
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ValidationError("port must be an integer in [1, 65535]");
  }
  return port;
}

/** Validate an optional name override: a non-empty string, trimmed, when present. */
function validateName(value: unknown): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ValidationError("name must be a non-empty string");
  }
  return assertTextLength(value.trim(), "name");
}

/** Validate an optional group name: a non-empty string, trimmed, when present. */
function validateGroup(value: unknown): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ValidationError("group must be a non-empty string");
  }
  return assertTextLength(value.trim(), "group");
}

/**
 * Validate a `POST /api/services` body: a port to pin, plus optional name and group
 * overrides. Strict — unknown keys are rejected so a typo'd field 400s.
 */
export function validateServiceCreate(body: unknown): ServicePinInput {
  if (!isObject(body)) throw new ValidationError("body must be a JSON object");
  const input: ServicePinInput = { port: 0 };
  let hasPort = false;
  for (const key of Object.keys(body)) {
    if (key === "port") {
      input.port = validatePort(body.port);
      hasPort = true;
    } else if (key === "name") {
      input.name = validateName(body.name);
    } else if (key === "group") {
      input.group = validateGroup(body.group);
    } else {
      throw new ValidationError(`unknown service field: ${key}`);
    }
  }
  if (!hasPort) throw new ValidationError("port is required");
  return input;
}

/**
 * Validate a `PATCH /api/services/:port` body: name and/or group overrides (each
 * may be set to `null` to clear the override). At least one field must be present.
 */
export function validateServicePatch(body: unknown): ServicePatchInput {
  if (!isObject(body)) throw new ValidationError("body must be a JSON object");
  const allowed = new Set(["name", "group"]);
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) throw new ValidationError(`unknown service field: ${key}`);
  }
  if (!("name" in body) && !("group" in body)) {
    throw new ValidationError("body must include at least one of: name, group");
  }
  const patch: ServicePatchInput = {};
  if ("name" in body) patch.name = body.name === null ? null : validateName(body.name);
  if ("group" in body) patch.group = body.group === null ? null : validateGroup(body.group);
  return patch;
}
