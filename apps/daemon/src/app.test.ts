import { expect, test } from "bun:test";
import type { HealthResponse } from "@shared";
import { app } from "./app";

test("GET /api/health returns an ok health payload", async () => {
  const res = await app.request("/api/health");
  expect(res.status).toBe(200);

  const body = (await res.json()) as HealthResponse;
  expect(body.status).toBe("ok");
  expect(body.service).toBe("portyx-daemon");
  expect(typeof body.timestamp).toBe("string");
  expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
});

test("unknown routes 404", async () => {
  const res = await app.request("/nope");
  expect(res.status).toBe(404);
});
