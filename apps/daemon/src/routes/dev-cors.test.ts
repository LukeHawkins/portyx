import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "@daemon/app";
import { ConfigStore, EventBus, HistoryStore } from "@daemon/services";
import type { Hono } from "hono";
import { DEV_WEB_ORIGIN } from "./request-guard";

// The dev web origin gets CORS read access only outside production, so a page
// on the dev port can never read a live daemon's data.

let dir: string;
let app: Hono;
const savedEnv = process.env.NODE_ENV;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-cors-"));
  const store = new ConfigStore(dir);
  app = createApp(store, new EventBus(), { history: new HistoryStore(dir) });
});

afterEach(async () => {
  // Restore exactly: assigning undefined would store the string "undefined".
  if (savedEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = savedEnv;
  await rm(dir, { recursive: true, force: true });
});

function readConfigFromDevOrigin() {
  return app.request("http://127.0.0.1:37291/api/config", {
    headers: { Host: "127.0.0.1:37291", Origin: DEV_WEB_ORIGIN },
  });
}

test("production sends no CORS header to the dev origin", async () => {
  process.env.NODE_ENV = "production";
  const res = await readConfigFromDevOrigin();
  expect(res.headers.get("access-control-allow-origin")).toBeNull();
});

test("development allows the dev origin to read", async () => {
  process.env.NODE_ENV = "development";
  const res = await readConfigFromDevOrigin();
  expect(res.headers.get("access-control-allow-origin")).toBe(DEV_WEB_ORIGIN);
});
