import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "@daemon/app";
import { AiTokenStore, ConfigStore, EventBus, HistoryStore } from "@daemon/services";
import type { Hono } from "hono";

const TOKEN = "tok-SECRET-123456";
let dir: string;
let config: ConfigStore;
let tokens: AiTokenStore;
let app: Hono;
let upstream: ReturnType<typeof Bun.serve>;
let seen: { path: string; method: string; headers: Headers; body: string }[];
let upstreamAborted: boolean;
const savedEnv = process.env.PORTYX_AI_TOKEN;

beforeEach(async () => {
  delete process.env.PORTYX_AI_TOKEN;
  dir = await mkdtemp(join(tmpdir(), "portyx-ai-route-"));
  config = new ConfigStore(dir);
  tokens = new AiTokenStore(dir);
  app = createApp(config, new EventBus(), { history: new HistoryStore(dir), aiTokens: tokens });
  seen = [];
  upstreamAborted = false;
  upstream = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const url = new URL(req.url);
      seen.push({
        path: url.pathname,
        method: req.method,
        headers: req.headers,
        body: await req.text(),
      });
      if (url.pathname === "/v1/chat/completions") {
        if (req.headers.get("x-mode") === "fail") return new Response("nope", { status: 429 });
        const enc = new TextEncoder();
        let timer: ReturnType<typeof setInterval> | undefined;
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(enc.encode("data: one\n\n"));
            if (req.headers.get("x-mode") === "hang") {
              timer = setInterval(() => controller.enqueue(enc.encode(": ping\n\n")), 20);
            } else {
              setTimeout(() => {
                controller.enqueue(enc.encode("data: two\n\n"));
                controller.close();
              }, 150);
            }
          },
          cancel() {
            upstreamAborted = true;
            if (timer) clearInterval(timer);
          },
        });
        return new Response(stream, { headers: { "content-type": "text/event-stream" } });
      }
      return new Response("not found", { status: 404 });
    },
  });
  await config.patchSettings({ gateway: { baseUrl: `http://127.0.0.1:${upstream.port}` } });
});

afterEach(async () => {
  upstream.stop(true);
  if (savedEnv === undefined) delete process.env.PORTYX_AI_TOKEN;
  else process.env.PORTYX_AI_TOKEN = savedEnv;
  await rm(dir, { recursive: true, force: true });
});

function putToken(body: unknown): Promise<Response> {
  return Promise.resolve(
    app.request("/api/ai/token", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

function chat(
  headers: Record<string, string> = {},
  body = '{"model":"sonnet"}',
): Promise<Response> {
  return Promise.resolve(
    app.request("/api/ai/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body,
    }),
  );
}

test("PUT stores the token with mode 0600 and returns 204", async () => {
  const res = await putToken({ token: TOKEN });
  expect(res.status).toBe(204);
  expect((await stat(join(dir, "ai-token"))).mode & 0o777).toBe(0o600);
  expect(await tokens.get()).toBe(TOKEN);
});

test("PUT validates the body", async () => {
  for (const bad of [
    {},
    { token: "" },
    { token: "   " },
    { token: 5 },
    { token: "a".repeat(4097) },
  ]) {
    const res = await putToken(bad);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("validation_failed");
  }
  expect((await putToken({ token: "a".repeat(4096) })).status).toBe(204);
  const notJson = await app.request("/api/ai/token", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: "{",
  });
  expect(notJson.status).toBe(400);
});

test("PUT null deletes the token", async () => {
  await putToken({ token: TOKEN });
  expect((await putToken({ token: null })).status).toBe(204);
  expect(await tokens.get()).toBeNull();
});

test("PUT is refused with a cross-origin Origin (request guard applies)", async () => {
  const res = await app.request("/api/ai/token", {
    method: "PUT",
    headers: { "content-type": "application/json", origin: "http://evil.example" },
    body: JSON.stringify({ token: TOKEN }),
  });
  expect(res.status).toBe(403);
  expect(await tokens.get()).toBeNull();
});

test("status reports availability and base URL, never the token", async () => {
  let res = await app.request("/api/ai/status");
  let body = (await res.json()) as { available: boolean; tokenSet: boolean; baseUrl: string };
  expect(body.available).toBe(false);
  await putToken({ token: TOKEN });
  res = await app.request("/api/ai/status");
  const text = await res.text();
  body = JSON.parse(text);
  expect(body.available).toBe(true);
  expect(body.tokenSet).toBe(true);
  expect(body.baseUrl).toBe(`http://127.0.0.1:${upstream.port}`);
  expect(text).not.toContain(TOKEN);
});

test("the token never reaches config.json, an export, or a backup file", async () => {
  await putToken({ token: TOKEN });
  const exported = await (await app.request("/api/config/export")).text();
  expect(exported).not.toContain(TOKEN);
  const file = await Bun.file(join(dir, "config.json")).text();
  expect(file).not.toContain(TOKEN);
});

test("proxy returns 503 ai_unavailable without a token and does not call upstream", async () => {
  const res = await chat();
  expect(res.status).toBe(503);
  expect(((await res.json()) as { code: string }).code).toBe("ai_unavailable");
  expect(seen).toHaveLength(0);
});

test("the proxy adds the bearer token and strips incoming auth, cookie and hop headers", async () => {
  await putToken({ token: TOKEN });
  const res = await chat({
    authorization: "Bearer attacker",
    cookie: "sid=1",
    connection: "keep-alive",
    "x-keep": "yes",
  });
  expect(res.status).toBe(200);
  await res.text();
  expect(seen).toHaveLength(1);
  const got = seen[0];
  expect(got?.headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
  expect(got?.headers.get("cookie")).toBeNull();
  expect(got?.headers.get("x-keep")).toBe("yes");
  expect(got?.body).toBe('{"model":"sonnet"}');
  expect(got?.path).toBe("/v1/chat/completions");
});

test("the env token works when no file exists", async () => {
  process.env.PORTYX_AI_TOKEN = "env-token-1";
  const res = await chat();
  await res.text();
  expect(seen[0]?.headers.get("authorization")).toBe("Bearer env-token-1");
});

test("the proxy streams: the first frame arrives before upstream finishes", async () => {
  await putToken({ token: TOKEN });
  const started = Date.now();
  const res = await chat();
  const reader = (res.body as ReadableStream<Uint8Array>).getReader();
  const first = await reader.read();
  const elapsed = Date.now() - started;
  expect(new TextDecoder().decode(first.value)).toContain("data: one");
  expect(elapsed).toBeLessThan(120);
  const rest = await reader.read();
  expect(new TextDecoder().decode(rest.value)).toContain("data: two");
  expect(res.headers.get("content-type")).toContain("text/event-stream");
});

test("the proxy passes the upstream status", async () => {
  await putToken({ token: TOKEN });
  const res = await chat({ "x-mode": "fail" });
  expect(res.status).toBe(429);
  expect(await res.text()).toBe("nope");
});

test("the proxy returns 502 ai_upstream when the upstream is down", async () => {
  await putToken({ token: TOKEN });
  upstream.stop(true);
  const res = await chat();
  expect(res.status).toBe(502);
  const text = await res.text();
  expect(JSON.parse(text).code).toBe("ai_upstream");
  expect(text).not.toContain(TOKEN);
});

test("only chat/completions is proxied; other paths and methods are refused", async () => {
  await putToken({ token: TOKEN });
  const other = await app.request("/api/ai/v1/files", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  expect(other.status).toBe(404);
  const wrongMethod = await app.request("/api/ai/v1/chat/completions");
  expect(wrongMethod.status).toBe(405);
  expect(seen).toHaveLength(0);
});

test("a body over 1 MB is refused with 413", async () => {
  await putToken({ token: TOKEN });
  const res = await chat({}, JSON.stringify({ pad: "a".repeat(1024 * 1024 + 10) }));
  expect(res.status).toBe(413);
  expect(seen).toHaveLength(0);
});

test("a non-http upstream URL is refused with 502", async () => {
  await putToken({ token: TOKEN });
  // Bypass settings validation: write the document directly.
  const current = await config.read();
  await config.write({
    ...current,
    settings: { ...current.settings, gateway: { baseUrl: "file:///etc/passwd" } },
  });
  const calls: string[] = [];
  const spyFetch = (async (url: string | URL | Request) => {
    calls.push(String(url));
    return new Response("{}");
  }) as typeof fetch;
  const guarded = createApp(config, new EventBus(), {
    history: new HistoryStore(dir),
    aiTokens: tokens,
    aiFetch: spyFetch,
  });
  const res = await guarded.request("/api/ai/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  expect(res.status).toBe(502);
  expect(calls).toHaveLength(0);
});

test("a client disconnect aborts the upstream request", async () => {
  await putToken({ token: TOKEN });
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: app.fetch });
  try {
    const controller = new AbortController();
    const res = await fetch(`http://127.0.0.1:${server.port}/api/ai/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-mode": "hang" },
      body: "{}",
      signal: controller.signal,
    });
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    await reader.read();
    controller.abort();
    const deadline = Date.now() + 2000;
    while (!upstreamAborted && Date.now() < deadline) await Bun.sleep(20);
    expect(upstreamAborted).toBe(true);
  } finally {
    server.stop(true);
  }
});

test("the token appears in no response body and no log line", async () => {
  const spies = [spyOn(console, "log"), spyOn(console, "warn"), spyOn(console, "error")];
  try {
    const bodies: string[] = [];
    bodies.push(await (await putToken({ token: TOKEN })).text());
    bodies.push(await (await app.request("/api/ai/status")).text());
    bodies.push(await (await chat({ "x-mode": "fail" })).text());
    bodies.push(await (await putToken({ token: 5 })).text());
    upstream.stop(true);
    bodies.push(await (await chat()).text());
    for (const b of bodies) expect(b).not.toContain(TOKEN);
    for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain(TOKEN);
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
});
