import type { ServicePinInput } from "@daemon/services";
import { ValidationError } from "./config-validation";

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
  return value.trim();
}

/**
 * Validate a `POST /api/services` body: a port to pin, plus an optional name
 * override. Strict — unknown keys are rejected so a typo'd field 400s.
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
    } else {
      throw new ValidationError(`unknown service field: ${key}`);
    }
  }
  if (!hasPort) throw new ValidationError("port is required");
  return input;
}

/**
 * Validate a `PATCH /api/services/:port` body: the name override to set, or
 * `null` to clear it and fall back to the auto-detected name.
 */
export function validateServiceRename(body: unknown): string | null {
  if (!isObject(body) || !("name" in body)) {
    throw new ValidationError("body must be an object with a 'name' field");
  }
  for (const key of Object.keys(body)) {
    if (key !== "name") throw new ValidationError(`unknown service field: ${key}`);
  }
  return body.name === null ? null : validateName(body.name);
}
