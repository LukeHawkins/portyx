import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { AppsResponse } from "@shared";
import { Hono } from "hono";

const APP_DIRS = [
  "/Applications",
  "/System/Applications",
  join(process.env.HOME ?? "/", "Applications"),
];

async function listAppsIn(dir: string): Promise<{ name: string; path: string }[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries
      .filter((e) => e.isDirectory() && e.name.endsWith(".app"))
      .map((e) => ({ name: e.name.slice(0, -4), path: join(dir, e.name) }));
  } catch {
    return [];
  }
}

/** `GET /api/apps` — list installed .app bundles from standard macOS directories. */
export function appRoutes(): Hono {
  return new Hono().get("/", async (c) => {
    const results = await Promise.all(APP_DIRS.map(listAppsIn));
    const seen = new Set<string>();
    const apps: { name: string; path: string }[] = [];
    for (const list of results) {
      for (const app of list) {
        if (!seen.has(app.name)) {
          seen.add(app.name);
          apps.push(app);
        }
      }
    }
    apps.sort((a, b) => a.name.localeCompare(b.name));
    return c.json({ apps } satisfies AppsResponse);
  });
}
