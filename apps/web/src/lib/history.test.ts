import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { recordHistory, recordShortcut, recordTyped } from "./history";

const origFetch = globalThis.fetch;
let calls: { url: string; init: RequestInit }[] = [];
let impl: () => Promise<Response>;

beforeEach(() => {
  calls = [];
  impl = () => Promise.resolve(new Response(null, { status: 204 }));
  globalThis.fetch = mock((url: string, init: RequestInit) => {
    calls.push({ url, init });
    return impl();
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = origFetch;
});

test("records with keepalive so the request survives navigation", async () => {
  await recordShortcut("gh");
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe("/api/history");
  expect(calls[0].init.method).toBe("POST");
  expect(calls[0].init.keepalive).toBe(true);
  expect(JSON.parse(String(calls[0].init.body))).toEqual({ kind: "shortcut", value: "gh" });
});

test("never rejects or throws, even when fetch fails", async () => {
  impl = () => Promise.reject(new Error("offline"));
  await expect(recordHistory({ kind: "search", value: "x" })).resolves.toBeUndefined();
  globalThis.fetch = (() => {
    throw new Error("sync boom");
  }) as unknown as typeof fetch;
  await expect(recordHistory({ kind: "search", value: "x" })).resolves.toBeUndefined();
});

test("a typed URL records kind url with the full URL", async () => {
  await recordTyped({ kind: "url", url: "https://example.com/a" }, "example.com/a");
  expect(JSON.parse(String(calls[0].init.body))).toEqual({
    kind: "url",
    value: "https://example.com/a",
  });
});

test("a web search records kind search with the trimmed query", async () => {
  await recordTyped({ kind: "query", url: "https://www.google.com/search?q=x" }, "  how to x ");
  expect(JSON.parse(String(calls[0].init.body))).toEqual({ kind: "search", value: "how to x" });
});

test("a non-http typed URL is not recorded", async () => {
  await recordTyped({ kind: "url", url: "ftp://host/file" }, "ftp://host/file");
  expect(calls).toHaveLength(0);
});
