import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ResolvedMeta, ShortcutIcons } from "./shortcut-icons";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "portyx-icons-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** Build a fetch stub from a URL → Response factory map; unknown URLs 404. */
function fetchFrom(routes: Record<string, () => Response>): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input.toString();
    return routes[url]?.() ?? new Response("nope", { status: 404 });
  }) as typeof fetch;
}

/** Cache one page URL through the production path (`warmBatch`), then read it back. */
async function ensure(icons: ShortcutIcons, url: string): Promise<ResolvedMeta> {
  await icons.warmBatch({ pageUrls: [url], overrides: [] });
  return icons.resolve(url);
}

const html = (body: string) => new Response(body, { headers: { "content-type": "text/html" } });
const png = () =>
  new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } });

test("warmBatch fetches title + linked favicon, then resolve() returns them cached", async () => {
  const icons = new ShortcutIcons(
    dir,
    fetchFrom({
      "https://site.com": () =>
        html('<head><title>My Site</title><link rel="icon" href="/icon.png"></head>'),
      "https://site.com/icon.png": png,
    }),
  );

  const meta = await ensure(icons, "https://site.com");
  expect(meta.title).toBe("My Site");
  expect(meta.iconHash).toMatch(/^[0-9a-f]+$/);

  // resolve() (no network) returns the same cached metadata.
  expect(await icons.resolve("https://site.com")).toEqual(meta);

  // The cached favicon is servable with its content-type.
  const file = await icons.iconFile(meta.iconHash ?? "");
  expect(file?.contentType).toBe("image/png");
});

test("falls back to /favicon.ico when the page links no icon", async () => {
  const icons = new ShortcutIcons(
    dir,
    fetchFrom({
      "https://site.com": () => html("<head><title>No Link</title></head>"),
      "https://site.com/favicon.ico": () =>
        new Response(new Uint8Array([9]), { headers: { "content-type": "image/x-icon" } }),
    }),
  );

  const meta = await ensure(icons, "https://site.com");
  expect(meta.title).toBe("No Link");
  expect(meta.iconHash).toBeTruthy();
});

test("a missing favicon yields a title but no icon (and isn't refetched)", async () => {
  let calls = 0;
  const icons = new ShortcutIcons(dir, ((input: string | URL | Request) => {
    calls++;
    const url = input.toString();
    if (url === "https://site.com") {
      return Promise.resolve(html("<head><title>Only Title</title></head>"));
    }
    return Promise.resolve(new Response("nope", { status: 404 })); // /favicon.ico 404s
  }) as typeof fetch);

  const meta = await ensure(icons, "https://site.com");
  expect(meta.title).toBe("Only Title");
  expect(meta.iconHash).toBeUndefined();
  expect(await icons.has("https://site.com")).toBe(true);

  // A second ensure is served from cache — no new fetches.
  const before = calls;
  await ensure(icons, "https://site.com");
  expect(calls).toBe(before);
});

test("a non-HTML response caches empty metadata", async () => {
  const icons = new ShortcutIcons(
    dir,
    fetchFrom({
      "https://api.site.com": () =>
        new Response("{}", { headers: { "content-type": "application/json" } }),
    }),
  );
  expect(await ensure(icons, "https://api.site.com")).toEqual({});
  expect(await icons.has("https://api.site.com")).toBe(true);
});

test("the index persists to disk: a fresh instance resolves without refetching", async () => {
  const fetcher = fetchFrom({
    "https://site.com": () =>
      html('<head><title>Persisted</title><link rel="icon" href="/i.png"></head>'),
    "https://site.com/i.png": png,
  });
  await ensure(new ShortcutIcons(dir, fetcher), "https://site.com");

  // A second instance over the same dir reads the cached index from disk.
  const reread = new ShortcutIcons(dir, fetchFrom({})); // empty router → would 404 any fetch
  const meta = await reread.resolve("https://site.com");
  expect(meta.title).toBe("Persisted");
  expect((await reread.iconFile(meta.iconHash ?? ""))?.contentType).toBe("image/png");
});

test("concurrent warmBatch runs of different URLs both land in the index", async () => {
  const icons = new ShortcutIcons(
    dir,
    fetchFrom({
      "https://a.test": () => html("<head><title>A</title></head>"),
      "https://b.test": () => html("<head><title>B</title></head>"),
    }),
  );

  // Without serialized index commits, these read-modify-write the shared index
  // concurrently and one entry can be lost.
  await Promise.all([
    icons.warmBatch({ pageUrls: ["https://a.test", "https://b.test"], overrides: [] }),
    icons.warmBatch({ pageUrls: ["https://a.test", "https://b.test"], overrides: [] }),
  ]);

  // A fresh instance reads the persisted index from disk (no in-memory cache).
  const reread = new ShortcutIcons(dir, fetchFrom({}));
  expect((await reread.resolve("https://a.test")).title).toBe("A");
  expect((await reread.resolve("https://b.test")).title).toBe("B");
});

const publicDns = async () => ["93.184.216.34"];
const pageWithIcon = (iconHref: string) => () =>
  html(`<head><title>T</title><link rel="icon" href="${iconHref}"></head>`);

test("never caches an SVG favicon", async () => {
  const icons = new ShortcutIcons(
    dir,
    fetchFrom({
      "https://site.com": pageWithIcon("/i.svg"),
      "https://site.com/i.svg": () =>
        new Response("<svg onload=alert(1)/>", { headers: { "content-type": "image/svg+xml" } }),
    }),
    publicDns,
  );
  const meta = await ensure(icons, "https://site.com");
  expect(meta.title).toBe("T");
  expect(meta.iconHash).toBeUndefined();
  expect((await readdir(dir)).filter((f) => f.endsWith(".svg"))).toEqual([]);
});

test("a favicon with an unlisted content-type is not cached", async () => {
  const icons = new ShortcutIcons(
    dir,
    fetchFrom({
      "https://site.com": pageWithIcon("/i"),
      "https://site.com/i": () =>
        new Response("<html>", { headers: { "content-type": "image/unknown" } }),
    }),
  );
  expect((await ensure(icons, "https://site.com")).iconHash).toBeUndefined();
});

test("an already-cached SVG is treated as missing", async () => {
  const hash = "a".repeat(40);
  await writeFile(join(dir, `${hash}.svg`), "<svg onload=alert(1)/>");
  await writeFile(
    join(dir, "index.json"),
    JSON.stringify({ [hash]: { icon: { ext: "svg", contentType: "image/svg+xml" } } }),
  );
  expect(await new ShortcutIcons(dir, fetchFrom({})).iconFile(hash)).toBeNull();
});

test("a favicon body over 512 KB is not cached; one under is", async () => {
  const big = new Uint8Array(512 * 1024 + 1).fill(1);
  const ok = new Uint8Array(512 * 1024).fill(1);
  const mk = (body: Uint8Array) =>
    new ShortcutIcons(
      dir,
      fetchFrom({
        "https://site.com": pageWithIcon("/i.png"),
        "https://site.com/i.png": () =>
          new Response(body, { headers: { "content-type": "image/png" } }),
      }),
    );
  expect((await ensure(mk(big), "https://site.com")).iconHash).toBeUndefined();
  await rm(dir, { recursive: true, force: true });
  expect((await ensure(mk(ok), "https://site.com")).iconHash).toBeDefined();
});

test("an icon on another origin that resolves to a private address is never fetched", async () => {
  const fetched: string[] = [];
  const fetcher = (async (input: string | URL | Request) => {
    const url = String(input);
    fetched.push(url);
    return url === "https://site.com" ? pageWithIcon("http://169.254.169.254/icon.png")() : png();
  }) as typeof fetch;
  const icons = new ShortcutIcons(dir, fetcher, publicDns);
  expect((await ensure(icons, "https://site.com")).iconHash).toBeUndefined();
  expect(fetched).toEqual(["https://site.com"]);

  // Same for a public name that resolves to loopback.
  fetched.length = 0;
  const dns = async (h: string) => (h === "cdn.test" ? ["127.0.0.1"] : ["93.184.216.34"]);
  const icons2 = new ShortcutIcons(
    dir,
    (async (i: string | URL | Request) => {
      fetched.push(String(i));
      return String(i) === "https://site2.com" ? pageWithIcon("https://cdn.test/i.png")() : png();
    }) as typeof fetch,
    dns,
  );
  expect((await ensure(icons2, "https://site2.com")).iconHash).toBeUndefined();
  expect(fetched).toEqual(["https://site2.com"]);
});

test("the user's own local shortcut and its same-origin icon may be loopback", async () => {
  const icons = new ShortcutIcons(
    dir,
    fetchFrom({
      "http://localhost:3000": pageWithIcon("/i.png"),
      "http://localhost:3000/i.png": png,
    }),
  );
  expect((await ensure(icons, "http://localhost:3000")).iconHash).toBeDefined();
});

test("a redirected page whose icon sits on a private origin is refused", async () => {
  const icons = new ShortcutIcons(
    dir,
    fetchFrom({
      "https://site.com": pageWithIcon("http://127.0.0.1:9/i.png"),
      "http://127.0.0.1:9/i.png": png,
    }),
    publicDns,
  );
  expect((await ensure(icons, "https://site.com")).iconHash).toBeUndefined();
});

test("warmBatch fetches an iconUrl override, prunes dead entries and writes the index once", async () => {
  const fetcher = fetchFrom({
    "https://a.test": pageWithIcon("/i.png"),
    "https://a.test/i.png": png,
    "https://b.test": pageWithIcon("/i.png"),
    "https://b.test/i.png": png,
    "https://cdn.test/o.png": png,
  });
  const icons = new ShortcutIcons(dir, fetcher, publicDns);
  const persist = spyOn(icons as unknown as { persist: () => Promise<void> }, "persist");
  const changed = await icons.warmBatch({
    pageUrls: ["https://a.test", "https://b.test"],
    overrides: [{ iconUrl: "https://cdn.test/o.png" }],
  });
  expect(changed).toBe(true);
  expect(persist).toHaveBeenCalledTimes(1);
  expect(await icons.resolveOverride("https://cdn.test/o.png")).toBeDefined();
  const bHash = (await icons.resolve("https://b.test")).iconHash ?? "";
  const bFile = (await icons.iconFile(bHash))?.path ?? "";
  expect((await readdir(dir)).length).toBeGreaterThanOrEqual(4);

  // b.test and the override are gone from the shortcuts: entries and files are pruned.
  persist.mockClear();
  await icons.warmBatch({ pageUrls: ["https://a.test"], overrides: [] });
  expect(persist).toHaveBeenCalledTimes(1);
  expect(await icons.has("https://b.test")).toBe(false);
  expect(await icons.resolveOverride("https://cdn.test/o.png")).toBeUndefined();
  await expect(stat(bFile)).rejects.toThrow();
  expect(await icons.has("https://a.test")).toBe(true);

  // Nothing new and nothing to prune: no write at all.
  persist.mockClear();
  expect(await icons.warmBatch({ pageUrls: ["https://a.test"], overrides: [] })).toBe(false);
  expect(persist).not.toHaveBeenCalled();
});

test("the cache folder is 0700 and cached files are 0600", async () => {
  const sub = join(dir, "cache");
  const icons = new ShortcutIcons(
    sub,
    fetchFrom({ "https://site.com": pageWithIcon("/i.png"), "https://site.com/i.png": png }),
  );
  await ensure(icons, "https://site.com");
  expect((await stat(sub)).mode & 0o777).toBe(0o700);
  for (const f of await readdir(sub)) expect((await stat(join(sub, f))).mode & 0o777).toBe(0o600);
});

test("publicOnly targets on loopback or private hosts are never fetched or indexed", async () => {
  const fetched: string[] = [];
  const fetcher = (async (input: string | URL | Request) => {
    fetched.push(String(input));
    return pageWithIcon("/i.png")();
  }) as typeof fetch;
  const dns = async (h: string) =>
    h === "evil.test" ? ["10.0.0.5"] : h === "localhost" ? ["127.0.0.1"] : ["93.184.216.34"];
  const icons = new ShortcutIcons(dir, fetcher, dns);
  const targets = [
    "http://127.0.0.1:8080",
    "http://localhost:3000",
    "http://192.168.1.1",
    "http://100.100.1.1",
    "https://evil.test",
  ];
  await icons.warmBatch({
    pageUrls: targets,
    overrides: [{ iconUrl: "http://169.254.169.254/i.png" }],
    publicOnly: new Set([...targets, "http://169.254.169.254/i.png"]),
  });
  expect(fetched).toEqual([]);
  for (const t of targets) expect(await icons.has(t)).toBe(false);
});

test("a publicOnly page that redirects to a public name resolving private is not fetched", async () => {
  const fetched: string[] = [];
  const dns = async () => ["127.0.0.1"];
  const icons = new ShortcutIcons(
    dir,
    (async (input: string | URL | Request) => {
      fetched.push(String(input));
      return html("<title>x</title>");
    }) as typeof fetch,
    dns,
  );
  await icons.warmBatch({
    pageUrls: ["https://rebind.test"],
    overrides: [],
    publicOnly: new Set(["https://rebind.test"]),
  });
  expect(fetched).toEqual([]);
});

test("without publicOnly the owner's own localhost shortcut is still warmed", async () => {
  const icons = new ShortcutIcons(
    dir,
    fetchFrom({
      "http://localhost:3000": pageWithIcon("/i.png"),
      "http://localhost:3000/i.png": png,
    }),
  );
  await icons.warmBatch({ pageUrls: ["http://localhost:3000"], overrides: [] });
  expect((await icons.resolve("http://localhost:3000")).iconHash).toBeDefined();
});

test("a publicOnly public page is fetched normally", async () => {
  const icons = new ShortcutIcons(
    dir,
    fetchFrom({ "https://site.com": pageWithIcon("/i.png"), "https://site.com/i.png": png }),
    publicDns,
  );
  await icons.warmBatch({
    pageUrls: ["https://site.com"],
    overrides: [],
    publicOnly: new Set(["https://site.com"]),
  });
  expect((await icons.resolve("https://site.com")).iconHash).toBeDefined();
});

test("an older warmBatch never prunes an entry a newer one fetched", async () => {
  let releaseA: () => void = () => {};
  const gate = new Promise<void>((r) => {
    releaseA = r;
  });
  let first = true;
  const fetcher = (async (input: string | URL | Request) => {
    const url = String(input);
    if (first) {
      first = false;
      await gate; // only the older batch's first fetch is slow
    }
    return html(`<title>${url}</title>`);
  }) as typeof fetch;
  const icons = new ShortcutIcons(dir, fetcher, publicDns);
  const older = icons.warmBatch({ pageUrls: ["https://a.test"], overrides: [] });
  const newer = icons.warmBatch({ pageUrls: ["https://a.test", "https://b.test"], overrides: [] });
  await Bun.sleep(50); // an unserialised newer batch fetches and commits `b` meanwhile
  releaseA();
  await Promise.all([older, newer]);
  expect(await icons.has("https://b.test")).toBe(true);
  expect(await icons.has("https://a.test")).toBe(true);
});

test("index entries cached before SVG was refused are dropped on load", async () => {
  const url = "https://old.test";
  const hash = createHash("sha1").update(url).digest("hex");
  await writeFile(join(dir, `${hash}.svg`), "<svg/>");
  await writeFile(
    join(dir, "index.json"),
    JSON.stringify({
      [hash]: { title: "Old", icon: { ext: "svg", contentType: "image/svg+xml" } },
    }),
  );
  const icons = new ShortcutIcons(
    dir,
    fetchFrom({ [url]: () => html("<title>New</title>") }),
    publicDns,
  );
  expect(await icons.has(url)).toBe(false);
  await icons.warmBatch({ pageUrls: [url], overrides: [] });
  expect((await icons.resolve(url)).title).toBe("New");
});
