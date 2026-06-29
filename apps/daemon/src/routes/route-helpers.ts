import type { Context } from "hono";
import { ValidationError } from "./config-validation";

/** Thrown when a request body isn't parseable JSON (distinct code from validation). */
export class BadRequestError extends Error {}

/** Parse a request's JSON body, throwing `BadRequestError` on malformed input. */
export async function jsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new BadRequestError();
  }
}

/** Map a thrown request error to the standard `{ error, code }` 400, else rethrow. */
export function errorResponse(c: Context, err: unknown): Response {
  if (err instanceof BadRequestError) {
    return c.json({ error: "request body must be valid JSON", code: "bad_request" }, 400);
  }
  if (err instanceof ValidationError) {
    return c.json({ error: err.message, code: "validation_failed" }, 400);
  }
  throw err;
}
