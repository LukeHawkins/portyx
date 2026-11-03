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
/** Only the AI calls count: a live portyx daemon on this Mac probes every local port with `GET /`. */
const chatCalls = () => seen.filter((r) => r.path === "/v1/chat/completions");
const failMsg = () => `upstream paths: ${JSON.stringify(seen.map((r) => `${r.method} ${r.path}`))}`;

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
      const text = await req.text();
      seen.push({ path: url.pathname, method: req.method, headers: req.headers, body: text });
      const mode = text.includes('"mode":"fail"')
        ? "fail"
        : text.includes('"mode":"hang"')
          ? "hang"
          : text.includes('"mode":"text"')
            ? "text"
            : text.includes('"mode":"redirect"')
              ? "redirect"
              : "";
      if (url.pathname === "/v1/chat/completions") {
        if (mode === "fail") {
          return Response.json({ error: "nope" }, { status: 429 });
        }
        if (mode === "text")
          return new Response("<script>1</script>", { headers: { "content-type": "text/html" } });
        if (mode === "redirect") {
          return new Response(null, {
            status: 307,
            headers: { location: "http://example.invalid/x", "content-type": "application/json" },
          });
        }
        const enc = new TextEncoder();
        let timer: ReturnType<typeof setInterval> | undefined;
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(enc.encode("data: one\n\n"));
            if (mode === "hang") {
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
  expect(chatCalls().length, failMsg()).toBe(0);
});

test("the proxy adds the bearer token and strips incoming auth, cookie and hop headers", async () => {
  await putToken({ token: TOKEN });
  const res = await chat({
    authorization: "Bearer attacker",
    cookie: "sid=1",
    connection: "keep-alive",
    "x-keep": "yes",
    accept: "text/event-stream",
  });
  expect(res.status).toBe(200);
  await res.text();
  expect(chatCalls().length, failMsg()).toBe(1);
  const got = chatCalls()[0];
  expect(got?.headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
  expect(got?.headers.get("cookie")).toBeNull();
  expect(got?.headers.get("x-keep")).toBeNull();
  expect(got?.headers.get("accept")).toBe("text/event-stream");
  expect(got?.body).toBe('{"model":"sonnet"}');
  expect(got?.path).toBe("/v1/chat/completions");
});

test("the env token works when no file exists", async () => {
  process.env.PORTYX_AI_TOKEN = "env-token-1";
  const res = await chat();
  await res.text();
  expect(chatCalls()[0]?.headers.get("authorization")).toBe("Bearer env-token-1");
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
  const res = await chat({}, '{"mode":"fail"}');
  expect(res.status).toBe(429);
  expect(await res.json()).toEqual({ error: "nope" });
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
  expect(chatCalls().length, failMsg()).toBe(0);
});

test("a body over 1 MB is refused with 413", async () => {
  await putToken({ token: TOKEN });
  const res = await chat({}, JSON.stringify({ pad: "a".repeat(1024 * 1024 + 10) }));
  expect(res.status).toBe(413);
  expect(chatCalls().length, failMsg()).toBe(0);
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
      headers: { "content-type": "application/json" },
      body: '{"mode":"hang"}',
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
    bodies.push(await (await chat({}, '{"mode":"fail"}')).text());
    bodies.push(await (await putToken({ token: 5 })).text());
    upstream.stop(true);
    bodies.push(await (await chat()).text());
    for (const b of bodies) expect(b).not.toContain(TOKEN);
    for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain(TOKEN);
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
});

const BAD_TOKENS = ["abc\ndef", "abc\u00a0def", "abc\u200bdef", "abc def", "tok\u00e9n"];

test("PUT refuses a token with a newline, NBSP, zero-width or non-ASCII character", async () => {
  for (const token of BAD_TOKENS) {
    const res = await putToken({ token });
    expect(res.status).toBe(400);
  }
  expect(await tokens.get()).toBeNull();
});

test("a bad token in the file or the env is not used and never reaches a header or a log", async () => {
  const spies = [spyOn(console, "log"), spyOn(console, "warn"), spyOn(console, "error")];
  try {
    await Bun.write(join(dir, "ai-token"), "bad\u200btoken\n");
    process.env.PORTYX_AI_TOKEN = "env\u00a0token";
    const res = await chat();
    expect(res.status).toBe(503);
    expect(chatCalls().length, failMsg()).toBe(0);
    for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain("token");
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
});

test("an unhandled error logs the name and route only, and returns the repo error shape", async () => {
  await putToken({ token: TOKEN });
  const spies = [spyOn(console, "log"), spyOn(console, "warn"), spyOn(console, "error")];
  try {
    const throwing = createApp(config, new EventBus(), {
      history: new HistoryStore(dir),
      aiTokens: tokens,
      aiFetch: (async () => {
        throw new Error(`secret Bearer ${TOKEN}`);
      }) as unknown as typeof fetch,
    });
    // The proxy catches fetch errors itself, so force one from the store instead.
    spyOn(config, "read").mockRejectedValueOnce(new Error(`Bearer ${TOKEN}`));
    const res = await throwing.request("/api/ai/status");
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "internal error", code: "internal_error" });
    const logged = JSON.stringify(spies.map((spy) => spy.mock.calls));
    expect(logged).not.toContain(TOKEN);
    expect(logged).toContain("/api/ai/status");
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
});

test("PUT /api/ai/token has a small body limit, the proxy keeps 1 MB", async () => {
  await putToken({ token: TOKEN });
  const big = await putToken({ token: "a".repeat(9 * 1024) });
  expect(big.status).toBe(413);
  const ok = await chat({}, JSON.stringify({ pad: "a".repeat(512 * 1024) }));
  expect(ok.status).toBe(200);
  await ok.text();
});

test("a chunked body with no content-length is refused while streaming", async () => {
  await putToken({ token: TOKEN });
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: app.fetch });
  try {
    // 2 MB, then the stream stalls and never ends: only a limit enforced while streaming can answer.
    const chunk = new Uint8Array(256 * 1024).fill(97);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent++ < 8) controller.enqueue(chunk);
        else return new Promise<void>(() => {});
      },
    });
    const res = await fetch(`http://127.0.0.1:${server.port}/api/ai/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      duplex: "half",
      signal: AbortSignal.timeout(3000),
    } as RequestInit);
    expect(res.status).toBe(413);
    expect(chatCalls().length, failMsg()).toBe(0);
  } finally {
    server.stop(true);
  }
});

test("a proxied reply carries nosniff and a locked-down CSP", async () => {
  await putToken({ token: TOKEN });
  const res = await chat();
  await res.text();
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
});

test("an upstream reply that is not JSON or an event stream is a 502", async () => {
  await putToken({ token: TOKEN });
  const res = await chat({}, '{"mode":"text"}');
  expect(res.status).toBe(502);
  expect(((await res.json()) as { code: string }).code).toBe("ai_upstream");
});

test("an upstream redirect is a 502 and the prompt is sent once", async () => {
  await putToken({ token: TOKEN });
  const res = await chat({}, '{"mode":"redirect"}');
  expect(res.status).toBe(502);
  expect(((await res.json()) as { code: string }).code).toBe("ai_upstream");
  expect(chatCalls().length, failMsg()).toBe(1);
});

test("a plain http upstream to a non-loopback host is refused before any fetch", async () => {
  await putToken({ token: TOKEN });
  const current = await config.read();
  await config.write({
    ...current,
    settings: { ...current.settings, gateway: { baseUrl: "http://gateway.example.com" } },
  });
  const calls: string[] = [];
  const guarded = createApp(config, new EventBus(), {
    history: new HistoryStore(dir),
    aiTokens: tokens,
    aiFetch: (async (url: string | URL | Request) => {
      calls.push(String(url));
      return Response.json({});
    }) as typeof fetch,
  });
  const res = await guarded.request("/api/ai/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  expect(res.status).toBe(502);
  expect(calls).toHaveLength(0);
});

test("the abort listener is removed on success and the request uses a fresh connection", async () => {
  await putToken({ token: TOKEN });
  let init: RequestInit | undefined;
  const spyApp = createApp(config, new EventBus(), {
    history: new HistoryStore(dir),
    aiTokens: tokens,
    aiFetch: (async (_url: string | URL | Request, i?: RequestInit) => {
      init = i;
      return Response.json({ ok: true });
    }) as typeof fetch,
  });
  const client = new AbortController();
  const res = await spyApp.request(
    new Request("http://127.0.0.1:37291/api/ai/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
      signal: client.signal,
    }),
  );
  await res.text();
  client.abort();
  await Bun.sleep(10);
  expect(init?.signal?.aborted).toBe(false);
  expect(init?.keepalive).toBe(false);
});

test("the proxy lifts Bun's idle timeout for the request", async () => {
  await putToken({ token: TOKEN });
  const calls: number[] = [];
  const server = { timeout: (_r: Request, s: number) => calls.push(s) };
  const res = await app.request(
    "/api/ai/v1/chat/completions",
    { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
    { server },
  );
  await res.text();
  expect(calls).toEqual([0]);
});
