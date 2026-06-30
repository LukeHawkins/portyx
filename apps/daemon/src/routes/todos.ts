import type { TodoSync } from "@daemon/services";
import type { TodosResponse } from "@shared";
import { Hono } from "hono";
import { errorResponse, jsonBody } from "./route-helpers";
import { validateTodoCreate, validateTodoPatch } from "./todo-validation";

/**
 * `/api/todos` — the to-do snapshot (GET), CRUD, and a force-refresh. Every
 * mutation lands in the local store and pushes a fresh snapshot over SSE instantly
 * (`TodoSync`), then writes through to Reminders in the background — so the request
 * returns at local-store speed, never at `osascript` speed. Input is validated at
 * the edge; a missing id is a 404.
 */
export function todoRoutes(todos: TodoSync): Hono {
  return new Hono()
    .get("/", async (c) => c.json((await todos.snapshot()) satisfies TodosResponse))
    .post("/", async (c) => {
      try {
        const { title } = validateTodoCreate(await jsonBody(c));
        return c.json((await todos.add(title)) satisfies TodosResponse, 201);
      } catch (err) {
        return errorResponse(c, err);
      }
    })
    .post("/refresh", async (c) => c.json((await todos.refresh()) satisfies TodosResponse))
    .patch("/:id", async (c) => {
      try {
        const patch = validateTodoPatch(await jsonBody(c));
        const snapshot = await todos.update(c.req.param("id"), patch);
        if (!snapshot) return c.json({ error: "no to-do with that id", code: "not_found" }, 404);
        return c.json(snapshot satisfies TodosResponse);
      } catch (err) {
        return errorResponse(c, err);
      }
    })
    .delete("/:id", async (c) => {
      const snapshot = await todos.remove(c.req.param("id"));
      if (!snapshot) return c.json({ error: "no to-do with that id", code: "not_found" }, 404);
      return c.json(snapshot satisfies TodosResponse);
    });
}
