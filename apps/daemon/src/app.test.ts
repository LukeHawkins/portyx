import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigStore, EventBus, WallpaperStore } from "@daemon/services";
import type { DaemonEvent, HealthResponse, PortyxConfig, WallpaperListResponse } from "@shared";
import { app, createApp } from "./app";

const DEV_ORIGIN = "http://localhost:37293";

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

// Integration: the full edge → store → broadcast path on a throwaway store.
let dir: string;
let testApp: ReturnType<typeof createApp>;
let bus: EventBus;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-app-"));
  bus = new EventBus();
  testApp = createApp(new ConfigStore(dir), bus);
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test("GET /api/config returns the full config document", async () => {
  const res = await testApp.request("/api/config");
  expect(res.status).toBe(200);

  const config = (await res.json()) as PortyxConfig;
  expect(config.settings.theme).toBe("dark");
  expect(config.services).toEqual([]);
  expect(config.shortcuts).toEqual([]);
});

test("PATCH /api/config applies a valid patch and broadcasts the new config", async () => {
  const events: DaemonEvent[] = [];
  bus.subscribe((e) => events.push(e));

  const res = await testApp.request("/api/config", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ theme: "light", location: { label: "Berlin" } }),
  });
  expect(res.status).toBe(200);

  const config = (await res.json()) as PortyxConfig;
  expect(config.settings.theme).toBe("light");
  expect(config.settings.location.label).toBe("Berlin");

  // The change was broadcast so other tabs converge, and it persisted.
  expect(events).toHaveLength(1);
  expect(events[0]).toEqual({ type: "config", data: config });

  const reread = (await (await testApp.request("/api/config")).json()) as PortyxConfig;
  expect(reread.settings.theme).toBe("light");
});

test("PATCH /api/config rejects an invalid body with the standard error shape", async () => {
  const events: DaemonEvent[] = [];
  bus.subscribe((e) => events.push(e));

  const res = await testApp.request("/api/config", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ theme: "neon" }),
  });
  expect(res.status).toBe(400);

  const body = (await res.json()) as { error: string; code: string };
  expect(body.code).toBe("validation_failed");
  expect(typeof body.error).toBe("string");

  // A rejected patch neither broadcasts nor persists.
  expect(events).toHaveLength(0);
});

test("PATCH /api/config rejects a non-JSON body as bad_request", async () => {
  const res = await testApp.request("/api/config", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: "{ not json",
  });
  expect(res.status).toBe(400);

  const body = (await res.json()) as { code: string };
  expect(body.code).toBe("bad_request");
});

test("CORS is allowed for the dev origin and absent for others", async () => {
  const allowed = await testApp.request("/api/health", {
    headers: { Origin: DEV_ORIGIN },
  });
  expect(allowed.headers.get("access-control-allow-origin")).toBe(DEV_ORIGIN);

  const denied = await testApp.request("/api/health", {
    headers: { Origin: "http://evil.example" },
  });
  expect(denied.headers.get("access-control-allow-origin")).toBeNull();
});

test("GET /api/wallpapers lists available wallpapers from the injected store", async () => {
  const wpDir = await mkdtemp(join(tmpdir(), "portyx-wp-"));
  try {
    await writeFile(join(wpDir, "a.jpg"), "x");
    await writeFile(join(wpDir, "b.png"), "x");
    const wpApp = createApp(new ConfigStore(dir), new EventBus(), {
      wallpapers: new WallpaperStore(wpDir, join(wpDir, ".cache")),
    });

    const res = await wpApp.request("/api/wallpapers");
    expect(res.status).toBe(200);
    const body = (await res.json()) as WallpaperListResponse;
    expect(body.wallpapers).toEqual(["a.jpg", "b.png"]);
  } finally {
    await rm(wpDir, { recursive: true, force: true });
  }
});

test("GET /api/wallpapers/:name 404s for an unknown or unsafe name", async () => {
  const wpApp = createApp(new ConfigStore(dir), new EventBus(), {
    wallpapers: new WallpaperStore(dir, join(dir, ".cache")),
  });
  expect((await wpApp.request("/api/wallpapers/missing.jpg")).status).toBe(404);
  expect((await wpApp.request("/api/wallpapers/..%2Fsecret.jpg")).status).toBe(404);
});

test("with webDist set, the daemon serves the SPA and falls back to index.html", async () => {
  const dist = await mkdtemp(join(tmpdir(), "portyx-dist-"));
  try {
    await writeFile(join(dist, "index.html"), '<div id="root"></div>', "utf8");
    await writeFile(join(dist, "app.js"), "console.log(1)", "utf8");
    const prodApp = createApp(new ConfigStore(dir), new EventBus(), { webDist: dist });

    // Root and real assets are served from disk.
    expect((await prodApp.request("/")).status).toBe(200);
    expect((await prodApp.request("/app.js")).status).toBe(200);

    // Unknown client routes fall back to the SPA shell (200 + index.html).
    const fallback = await prodApp.request("/some/client/route");
    expect(fallback.status).toBe(200);
    expect(await fallback.text()).toContain('id="root"');

    // Unknown API paths are still a real 404, not the SPA.
    expect((await prodApp.request("/api/nope")).status).toBe(404);
    // The API keeps working alongside static serving.
    expect((await prodApp.request("/api/health")).status).toBe(200);
  } finally {
    await rm(dist, { recursive: true, force: true });
  }
});

// Security headers, static caching, precompressed negotiation and the body limit.

const SPA_HEADERS: Record<string, string> = {
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
};

async function spaDir(): Promise<string> {
  const d = await mkdtemp(join(tmpdir(), "portyx-spa-"));
  await mkdir(join(d, "assets"));
  await writeFile(join(d, "index.html"), '<div id="root"></div>');
  await writeFile(join(d, "robots.txt"), "plain");
  const js = `console.log("${"x".repeat(2048)}")`;
  await writeFile(join(d, "assets", "app-1.js"), js);
  await writeFile(join(d, "assets", "app-1.js.br"), "BROTLI-BYTES");
  await writeFile(join(d, "assets", "app-1.js.gz"), "GZIP-BYTES");
  return d;
}

test("SPA documents carry the CSP and the full security header set", async () => {
  const d = await spaDir();
  try {
    const spaApp = createApp(new ConfigStore(dir), new EventBus(), { webDist: d });
    for (const path of ["/", "/settings", "/robots.txt"]) {
      const res = await spaApp.request(path);
      const csp = res.headers.get("content-security-policy") ?? "";
      expect(csp).toContain("default-src 'none'");
      expect(csp).toContain("script-src 'self'");
      expect(csp).toContain("style-src 'self'");
      expect(csp).toContain("frame-ancestors 'none'");
      for (const [name, value] of Object.entries(SPA_HEADERS)) {
        expect(res.headers.get(name)).toBe(value);
      }
    }
  } finally {
    await rm(d, { recursive: true, force: true });
  }
});

test("API responses carry nosniff, referrer and CORP, errors included, and keep their own CSP", async () => {
  for (const path of ["/api/health", "/api/nope"]) {
    const res = await testApp.request(path);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(res.headers.get("content-security-policy")).toBeNull();
  }
  const own = createApp(new ConfigStore(dir), new EventBus());
  own.get("/api/own", (c) => {
    c.header("Content-Security-Policy", "sandbox");
    c.header("Cross-Origin-Resource-Policy", "cross-origin");
    return c.text("x");
  });
  const res = await own.request("/api/own");
  expect(res.headers.get("content-security-policy")).toBe("sandbox");
  expect(res.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
});

test("disk SPA: / and non-asset files revalidate, /assets is immutable", async () => {
  const d = await spaDir();
  try {
    const spaApp = createApp(new ConfigStore(dir), new EventBus(), { webDist: d });
    for (const path of ["/", "/index.html", "/robots.txt", "/some/route"]) {
      expect((await spaApp.request(path)).headers.get("cache-control")).toBe("no-cache");
    }
    const asset = await spaApp.request("/assets/app-1.js");
    expect(asset.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect((await spaApp.request("/assets/missing.js")).status).toBe(404);
  } finally {
    await rm(d, { recursive: true, force: true });
  }
});

test("disk SPA: precompressed files are served by Accept-Encoding", async () => {
  const d = await spaDir();
  try {
    const spaApp = createApp(new ConfigStore(dir), new EventBus(), { webDist: d });
    const get = (enc?: string) =>
      spaApp.request("/assets/app-1.js", enc ? { headers: { "accept-encoding": enc } } : {});
    const br = await get("gzip, br");
    expect(br.headers.get("content-encoding")).toBe("br");
    expect(await br.text()).toBe("BROTLI-BYTES");
    expect(br.headers.get("content-type")).toContain("javascript");
    expect(br.headers.get("vary")).toContain("Accept-Encoding");
    const gz = await get("gzip");
    expect(gz.headers.get("content-encoding")).toBe("gzip");
    expect(await gz.text()).toBe("GZIP-BYTES");
    const br0 = await get("br;q=0, gzip");
    expect(br0.headers.get("content-encoding")).toBe("gzip");
    const plain = await get();
    expect(plain.headers.get("content-encoding")).toBeNull();
    expect(await plain.text()).toContain("console.log");
    // A precompressed file is never a route of its own.
    expect((await spaApp.request("/assets/app-1.js.br")).status).toBe(404);
  } finally {
    await rm(d, { recursive: true, force: true });
  }
});

test("embedded SPA: precompressed negotiation and cache headers", async () => {
  const d = await spaDir();
  try {
    const manifest = {
      "index.html": join(d, "index.html"),
      "robots.txt": join(d, "robots.txt"),
      "assets/app-1.js": join(d, "assets", "app-1.js"),
      "assets/app-1.js.br": join(d, "assets", "app-1.js.br"),
      "assets/app-1.js.gz": join(d, "assets", "app-1.js.gz"),
    };
    const spaApp = createApp(new ConfigStore(dir), new EventBus(), { embeddedSpa: manifest });
    const br = await spaApp.request("/assets/app-1.js", {
      headers: { "accept-encoding": "br, gzip" },
    });
    expect(br.headers.get("content-encoding")).toBe("br");
    expect(await br.text()).toBe("BROTLI-BYTES");
    expect(br.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    const gz = await spaApp.request("/assets/app-1.js", { headers: { "accept-encoding": "gzip" } });
    expect(await gz.text()).toBe("GZIP-BYTES");
    expect((await spaApp.request("/assets/app-1.js.br")).status).toBe(404);
    expect((await spaApp.request("/robots.txt")).headers.get("cache-control")).toBe("no-cache");
    expect((await spaApp.request("/")).headers.get("cache-control")).toBe("no-cache");
    expect((await spaApp.request("/")).headers.get("content-security-policy")).toContain("'none'");
  } finally {
    await rm(d, { recursive: true, force: true });
  }
});

const hostHeaders = { host: "127.0.0.1:37291", "content-type": "application/json" };

test("an /api write over 256 KB is refused with 413, a smaller one passes", async () => {
  const post = (value: string) => {
    const body = JSON.stringify({ kind: "search", value });
    return testApp.request("/api/history", {
      method: "POST",
      headers: { ...hostHeaders, "content-length": String(new TextEncoder().encode(body).length) },
      body,
    });
  };
  const big = await post("a".repeat(300 * 1024));
  expect(big.status).toBe(413);
  expect(((await big.json()) as { code: string }).code).toBe("payload_too_large");
  expect((await post("ok")).status).not.toBe(413);
});

test("the config import keeps a 16 MB limit, above the 256 KB default", async () => {
  const send = (size: number) => {
    const body = JSON.stringify({ pad: "a".repeat(size) });
    return testApp.request("/api/config/import", {
      method: "POST",
      headers: { ...hostHeaders, "content-length": String(new TextEncoder().encode(body).length) },
      body,
    });
  };
  // 300 KB and 2 MB pass the size check (400 invalid config, not 413); above 16 MB is too large.
  expect((await send(300 * 1024)).status).toBe(400);
  expect((await send(2 * 1024 * 1024)).status).toBe(400);
  expect((await send(16 * 1024 * 1024 + 1024)).status).toBe(413);
});

test("the AI proxy keeps a 1 MB limit, above the 256 KB default", async () => {
  const body = "a".repeat(300 * 1024);
  const res = await testApp.request("/api/ai/v1/messages", {
    method: "POST",
    headers: { ...hostHeaders, "content-length": String(body.length) },
    body,
  });
  expect(res.status).not.toBe(413);
});

test("API, SSE and theme responses carry X-Frame-Options and COOP", async () => {
  for (const path of ["/api/health", "/api/nope", "/api/theme.css", "/api/events"]) {
    const res = await testApp.request(path);
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    await res.body?.cancel();
  }
});

test("the loopback Host check covers the SPA, not only /api", async () => {
  const d = await spaDir();
  try {
    const spaApp = createApp(new ConfigStore(dir), new EventBus(), { webDist: d });
    for (const path of ["/", "/settings", "/assets/app-1.js"]) {
      const bad = await spaApp.request(path, { headers: { host: "evil.example.com:37292" } });
      expect(bad.status).toBe(403);
      expect(((await bad.json()) as { code: string }).code).toBe("bad_host");
      const good = await spaApp.request(path, { headers: { host: "127.0.0.1:37292" } });
      expect(good.status).toBe(200);
    }
  } finally {
    await rm(d, { recursive: true, force: true });
  }
});
