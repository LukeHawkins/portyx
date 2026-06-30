import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ShortcutIcons } from "./shortcut-icons";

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

const html = (body: string) => new Response(body, { headers: { "content-type": "text/html" } });
const png = () =>
  new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } });

test("ensure() fetches title + linked favicon, then resolve() returns them cached", async () => {
  const icons = new ShortcutIcons(
    dir,
    fetchFrom({
      "https://site.com": () =>
        html('<head><title>My Site</title><link rel="icon" href="/icon.png"></head>'),
      "https://site.com/icon.png": png,
    }),
  );

  const meta = await icons.ensure("https://site.com");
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

  const meta = await icons.ensure("https://site.com");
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

  const meta = await icons.ensure("https://site.com");
  expect(meta.title).toBe("Only Title");
  expect(meta.iconHash).toBeUndefined();
  expect(await icons.has("https://site.com")).toBe(true);

  // A second ensure is served from cache — no new fetches.
  const before = calls;
  await icons.ensure("https://site.com");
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
  expect(await icons.ensure("https://api.site.com")).toEqual({});
  expect(await icons.has("https://api.site.com")).toBe(true);
});

test("the index persists to disk: a fresh instance resolves without refetching", async () => {
  const fetcher = fetchFrom({
    "https://site.com": () =>
      html('<head><title>Persisted</title><link rel="icon" href="/i.png"></head>'),
    "https://site.com/i.png": png,
  });
  await new ShortcutIcons(dir, fetcher).ensure("https://site.com");

  // A second instance over the same dir reads the cached index from disk.
  const reread = new ShortcutIcons(dir, fetchFrom({})); // empty router → would 404 any fetch
  const meta = await reread.resolve("https://site.com");
  expect(meta.title).toBe("Persisted");
  expect((await reread.iconFile(meta.iconHash ?? ""))?.contentType).toBe("image/png");
});

test("concurrent ensure() of different URLs both land in the index", async () => {
  const icons = new ShortcutIcons(
    dir,
    fetchFrom({
      "https://a.test": () => html("<head><title>A</title></head>"),
      "https://b.test": () => html("<head><title>B</title></head>"),
    }),
  );

  // Without serialized index commits, these read-modify-write the shared index
  // concurrently and one entry can be lost.
  await Promise.all([icons.ensure("https://a.test"), icons.ensure("https://b.test")]);

  // A fresh instance reads the persisted index from disk (no in-memory cache).
  const reread = new ShortcutIcons(dir, fetchFrom({}));
  expect((await reread.resolve("https://a.test")).title).toBe("A");
  expect((await reread.resolve("https://b.test")).title).toBe("B");
});
