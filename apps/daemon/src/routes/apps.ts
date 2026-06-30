import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { AppsResponse } from "@shared";
import { Hono } from "hono";

const APP_DIRS = [
  "/Applications",
  "/System/Applications",
  join(process.env.HOME ?? "/", "Applications"),
];

async function listAppsIn(
  dir: string,
  depth = 1,
): Promise<{ name: string; path: string }[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    const apps: { name: string; path: string }[] = [];
    const subdirs: string[] = [];
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      if (e.name.endsWith(".app")) {
        apps.push({ name: e.name.slice(0, -4), path: join(dir, e.name) });
      } else if (depth > 0) {
        subdirs.push(join(dir, e.name));
      }
    }
    // One level of subdirectories (e.g. /System/Applications/Utilities/).
    const nested = await Promise.all(subdirs.map((sub) => listAppsIn(sub, depth - 1)));
    for (const list of nested) apps.push(...list);
    return apps;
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
