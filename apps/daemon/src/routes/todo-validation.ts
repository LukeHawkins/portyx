import type { TodoPatch } from "@daemon/services";
import { ValidationError } from "./config-validation";

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Cap the title so a runaway paste can't bloat the store or the Reminders item. */
const MAX_TITLE_LENGTH = 1000;

/** A non-empty, trimmed, length-bounded to-do title. */
function validateTitle(value: unknown): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ValidationError("title must be a non-empty string");
  }
  const trimmed = value.trim();
  if (trimmed.length > MAX_TITLE_LENGTH) {
    throw new ValidationError(`title must be at most ${MAX_TITLE_LENGTH} characters`);
  }
  return trimmed;
}

/** Validate a `POST /api/todos` body: a single required `title`. Strict — unknown keys 400. */
export function validateTodoCreate(body: unknown): { title: string } {
  if (!isObject(body)) throw new ValidationError("body must be a JSON object");
  let title: string | undefined;
  for (const key of Object.keys(body)) {
    if (key === "title") {
      title = validateTitle(body.title);
    } else {
      throw new ValidationError(`unknown to-do field: ${key}`);
    }
  }
  if (title === undefined) throw new ValidationError("title is required");
  return { title };
}

/**
 * Validate a `PATCH /api/todos/:id` body: a completion toggle and/or a rename.
 * Requires at least one known field; rejects unknown keys.
 */
export function validateTodoPatch(body: unknown): TodoPatch {
  if (!isObject(body)) throw new ValidationError("body must be a JSON object");
  const patch: TodoPatch = {};
  for (const key of Object.keys(body)) {
    switch (key) {
      case "completed":
        if (typeof body.completed !== "boolean") {
          throw new ValidationError("completed must be a boolean");
        }
        patch.completed = body.completed;
        break;
      case "title":
        patch.title = validateTitle(body.title);
        break;
      default:
        throw new ValidationError(`unknown to-do field: ${key}`);
    }
  }
  if (patch.completed === undefined && patch.title === undefined) {
    throw new ValidationError("patch must change a field");
  }
  return patch;
}
