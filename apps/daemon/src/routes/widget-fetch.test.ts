import { expect, test } from "bun:test";
import type { WidgetLookup } from "@daemon/services/widget-lookup";
import type { WidgetManifest } from "@shared";
import { Hono } from "hono";
import { requestGuard } from "./request-guard";
import { widgetFetchRoutes } from "./widget-fetch";

const PUBLIC = async () => ["93.184.216.34"];

interface Call {
  url: string;
  init: RequestInit;
}

/** A fake fetch that records each call and answers with `answer`. */
function fakeFetch(answer: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fn = ((input: string | URL | Request, init: RequestInit = {}) => {
    const url = typeof input === "string" ? input : input.toString();
    calls.push({ url, init });
    return Promise.resolve(answer(url, init));
  }) as unknown as typeof fetch;
  return { fn, calls };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function setup(
  options: {
    manifest?: WidgetManifest | null;
    enabled?: boolean;
    resolveHost?: (host: string) => Promise<string[]>;
    answer?: (url: string, init: RequestInit) => Response | Promise<Response>;
    timeoutMs?: number;
    maxBytes?: number;
  } = {},
) {
  const manifest =
    options.manifest === undefined
      ? { title: "Test", hosts: ["api.example.com"] }
      : options.manifest;
  const lookup: WidgetLookup = {
    get: (id) => (id === "demo" ? { manifest, enabled: options.enabled ?? true } : undefined),
  };
  const f = fakeFetch(options.answer ?? (() => json({ ok: true })));
  const app = new Hono().route(
    "/api/widgets",
    widgetFetchRoutes(lookup, {
      fetchImpl: f.fn,
      resolveHost: options.resolveHost ?? PUBLIC,
      timeoutMs: options.timeoutMs,
      maxBytes: options.maxBytes,
    }),
  );
  const get = (url: string | null, id = "demo", init: RequestInit = {}) =>
    app.request(
      `/api/widgets/${id}/fetch${url === null ? "" : `?url=${encodeURIComponent(url)}`}`,
      init,
    );
  return { app, get, calls: f.calls, lookup };
}

async function codeOf(res: Response): Promise<string> {
  return ((await res.json()) as { code: string }).code;
}

test("an unknown widget id is 404 unknown_widget", async () => {
  const { get, calls } = setup();
  const res = await get("https://api.example.com/x", "nope");
  expect(res.status).toBe(404);
  expect(await res.json()).toEqual({ error: expect.any(String), code: "unknown_widget" });
  expect(calls).toHaveLength(0);
});

test("a disabled widget is 403 widget_disabled", async () => {
  const { get, calls } = setup({ enabled: false });
  const res = await get("https://api.example.com/x");
  expect(res.status).toBe(403);
  expect(await codeOf(res)).toBe("widget_disabled");
  expect(calls).toHaveLength(0);
});

test.each([
  ["a missing url", null],
  ["text that is not a url", "not a url"],
  ["http", "http://api.example.com/x"],
  ["a file url", "file:///etc/passwd"],
  ["credentials", "https://user:pw@api.example.com/x"],
  ["a user name only", "https://user@api.example.com/x"],
  ["a custom port", "https://api.example.com:8443/x"],
  ["a very long url", `https://api.example.com/${"a".repeat(3000)}`],
])("%s is 400 bad_url", async (_name, url) => {
  const { get, calls } = setup();
  const res = await get(url);
  expect(res.status).toBe(400);
  expect(await codeOf(res)).toBe("bad_url");
  expect(calls).toHaveLength(0);
});

test.each([
  "https://example.com/x",
  "https://sub.api.example.com/x",
  "https://api.example.com.evil.test/x",
  "https://evilapi.example.com/x",
  "https://api.example.com./x",
])("host %s does not match the manifest host exactly: 403 host_not_allowed", async (url) => {
  const { get, calls } = setup();
  const res = await get(url);
  expect(res.status).toBe(403);
  expect(await codeOf(res)).toBe("host_not_allowed");
  expect(calls).toHaveLength(0);
});

test("a widget with no hosts, or no valid manifest, can read nothing", async () => {
  for (const manifest of [null, { title: "T" }, { title: "T", hosts: [] }]) {
    const { get, calls } = setup({ manifest });
    const res = await get("https://api.example.com/x");
    expect(res.status).toBe(403);
    expect(await codeOf(res)).toBe("host_not_allowed");
    expect(calls).toHaveLength(0);
  }
});

test("an exact host passes, in any letter case and with the default port", async () => {
  const { get, calls } = setup();
  expect((await get("https://API.Example.com/x?q=1")).status).toBe(200);
  expect((await get("https://api.example.com:443/y")).status).toBe(200);
  expect(calls.map((c) => c.url)).toEqual([
    "https://api.example.com/x?q=1",
    "https://api.example.com/y",
  ]);
});

test("a host that resolves to a private address is refused", async () => {
  const { get, calls } = setup({ resolveHost: async () => ["10.0.0.5"] });
  const res = await get("https://api.example.com/x");
  expect(res.status).toBe(403);
  expect(await codeOf(res)).toBe("host_not_allowed");
  expect(calls).toHaveLength(0);
});

test("one private address among public ones refuses the host (rebinding mix)", async () => {
  const { get, calls } = setup({ resolveHost: async () => ["93.184.216.34", "127.0.0.1"] });
  expect((await get("https://api.example.com/x")).status).toBe(403);
  expect(calls).toHaveLength(0);
});

test("a loopback IP in the manifest hosts is still refused", async () => {
  const { get, calls } = setup({ manifest: { title: "T", hosts: ["127.0.0.1", "[::1]"] } });
  expect((await get("https://127.0.0.1/x")).status).toBe(403);
  expect((await get("https://[::1]/x")).status).toBe(403);
  expect(calls).toHaveLength(0);
});

test("a host that does not resolve is 502 upstream_failed", async () => {
  const { get, calls } = setup({
    resolveHost: async () => {
      throw new Error("ENOTFOUND");
    },
  });
  const res = await get("https://api.example.com/x");
  expect(res.status).toBe(502);
  expect(await codeOf(res)).toBe("upstream_failed");
  expect(calls).toHaveLength(0);
});

test("JSON passes back with the body and the upstream status", async () => {
  const { get } = setup({ answer: () => json({ price: 42 }) });
  const res = await get("https://api.example.com/p");
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8");
  expect(await res.json()).toEqual({ price: 42 });
});

test("an upstream error status passes back with its JSON body", async () => {
  const { get } = setup({ answer: () => json({ message: "nope" }, 429) });
  const res = await get("https://api.example.com/p");
  expect(res.status).toBe(429);
  expect(await res.json()).toEqual({ message: "nope" });
});

test("a +json type counts as JSON", async () => {
  const { get } = setup({
    answer: () =>
      new Response("{}", {
        headers: { "content-type": "application/vnd.api+json; charset=utf-8" },
      }),
  });
  const res = await get("https://api.example.com/p");
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8");
});

test("text passes back as text/plain with hardening headers, never as a page", async () => {
  const { get } = setup({
    answer: () =>
      new Response("<script>alert(1)</script>", {
        headers: { "content-type": "text/html; charset=iso-8859-1" },
      }),
  });
  const res = await get("https://api.example.com/p");
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("text/plain; charset=iso-8859-1");
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  expect(res.headers.get("content-security-policy")).toContain("sandbox");
  expect(await res.text()).toBe("<script>alert(1)</script>");
});

test.each([
  ["image/png"],
  ["application/octet-stream"],
  ["application/xml"],
])("content type %s is 502 upstream_failed", async (type) => {
  const { get } = setup({ answer: () => new Response("x", { headers: { "content-type": type } }) });
  const res = await get("https://api.example.com/p");
  expect(res.status).toBe(502);
  expect(await codeOf(res)).toBe("upstream_failed");
});

test("a missing content type is 502 upstream_failed", async () => {
  const { get } = setup({ answer: () => new Response(new Uint8Array([1, 2, 3])) });
  // A Uint8Array body sets no content-type header.
  const res = await get("https://api.example.com/p");
  expect(res.status).toBe(502);
});

test("a body over the cap with no length header is 413 too_large", async () => {
  const { get } = setup({
    maxBytes: 100,
    answer: () =>
      new Response(JSON.stringify({ pad: "x".repeat(500) }), {
        headers: { "content-type": "application/json" },
      }),
  });
  const res = await get("https://api.example.com/p");
  expect(res.status).toBe(413);
  expect(await codeOf(res)).toBe("too_large");
});

test("a declared length over the cap is 413 without reading the body", async () => {
  const { get } = setup({
    maxBytes: 100,
    answer: () =>
      new Response("{}", {
        headers: { "content-type": "application/json", "content-length": "5000" },
      }),
  });
  expect((await get("https://api.example.com/p")).status).toBe(413);
});

test("a body of exactly the cap passes", async () => {
  const body = `"${"a".repeat(98)}"`;
  expect(body.length).toBe(100);
  const { get } = setup({
    maxBytes: 100,
    answer: () => new Response(body, { headers: { "content-type": "application/json" } }),
  });
  const res = await get("https://api.example.com/p");
  expect(res.status).toBe(200);
  expect((await res.text()).length).toBe(100);
});

test("the default cap is the shared WIDGET_FETCH_MAX_BYTES", async () => {
  const { WIDGET_FETCH_MAX_BYTES } = await import("@shared");
  const lookup: WidgetLookup = {
    get: () => ({ manifest: { title: "T", hosts: ["api.example.com"] }, enabled: true }),
  };
  const big = fakeFetch(
    () =>
      new Response("x".repeat(WIDGET_FETCH_MAX_BYTES + 1), {
        headers: { "content-type": "text/plain" },
      }),
  );
  const app = new Hono().route(
    "/api/widgets",
    widgetFetchRoutes(lookup, { fetchImpl: big.fn, resolveHost: PUBLIC }),
  );
  const res = await app.request(
    `/api/widgets/demo/fetch?url=${encodeURIComponent("https://api.example.com/")}`,
  );
  expect(res.status).toBe(413);
});

test("a slow upstream times out as 502 upstream_failed", async () => {
  const { get } = setup({
    timeoutMs: 30,
    answer: (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      }),
  });
  const res = await get("https://api.example.com/p");
  expect(res.status).toBe(502);
  expect(await codeOf(res)).toBe("upstream_failed");
});

test("a network error is 502 upstream_failed", async () => {
  const { get } = setup({
    answer: () => {
      throw new Error("ECONNRESET");
    },
  });
  const res = await get("https://api.example.com/p");
  expect(res.status).toBe(502);
  expect(await codeOf(res)).toBe("upstream_failed");
});

test("a redirect to another host is not followed and is 502", async () => {
  const { get, calls } = setup({
    manifest: { title: "T", hosts: ["api.example.com", "other.example.com"] },
    answer: () =>
      new Response(null, { status: 302, headers: { location: "https://other.example.com/" } }),
  });
  const res = await get("https://api.example.com/p");
  expect(res.status).toBe(502);
  expect(calls.map((c) => c.url)).toEqual(["https://api.example.com/p"]);
});

test("a redirect on the same origin is followed", async () => {
  const { get, calls } = setup({
    answer: (url) =>
      url.endsWith("/old")
        ? new Response(null, { status: 301, headers: { location: "/new" } })
        : json({ moved: true }),
  });
  const res = await get("https://api.example.com/old");
  expect(res.status).toBe(200);
  expect(calls.map((c) => c.url)).toEqual([
    "https://api.example.com/old",
    "https://api.example.com/new",
  ]);
});

test("the request is a plain GET with no cookie or auth header forwarded", async () => {
  const { get, calls } = setup();
  await get("https://api.example.com/p", "demo", {
    headers: {
      cookie: "session=secret",
      authorization: "Bearer secret",
      "x-api-key": "secret",
      origin: "http://localhost:5050",
    },
  });
  expect(calls).toHaveLength(1);
  const init = calls[0]?.init ?? {};
  expect(init.method).toBe("GET");
  expect(init.body).toBeUndefined();
  const names = Object.keys((init.headers ?? {}) as Record<string, string>).sort();
  expect(names).toEqual(["accept", "user-agent"]);
});

test("only GET is allowed: POST is 405", async () => {
  const { app, calls } = setup();
  const res = await app.request(
    `/api/widgets/demo/fetch?url=${encodeURIComponent("https://api.example.com/p")}`,
    { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
  );
  expect(res.status).toBe(405);
  expect(await codeOf(res)).toBe("method_not_allowed");
  expect(calls).toHaveLength(0);
});

test("the request guard covers the route: a foreign Host or a cross-site call is refused", async () => {
  const lookup: WidgetLookup = {
    get: () => ({ manifest: { title: "T", hosts: ["api.example.com"] }, enabled: true }),
  };
  const f = fakeFetch(() => json({}));
  const app = new Hono()
    .use("*", requestGuard())
    .route("/api/widgets", widgetFetchRoutes(lookup, { fetchImpl: f.fn, resolveHost: PUBLIC }));
  const url = `/api/widgets/demo/fetch?url=${encodeURIComponent("https://api.example.com/p")}`;
  const bad = await app.request(`http://evil.test${url}`, { headers: { host: "evil.test" } });
  expect(bad.status).toBe(403);
  const cross = await app.request(`http://localhost:5050${url}`, {
    headers: { host: "localhost:5050", "sec-fetch-site": "cross-site" },
  });
  expect(cross.status).toBe(403);
  const ok = await app.request(`http://localhost:5050${url}`, {
    headers: { host: "localhost:5050", "sec-fetch-site": "same-origin" },
  });
  expect(ok.status).toBe(200);
  expect(f.calls).toHaveLength(1);
});
