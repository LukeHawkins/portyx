import { afterAll, expect, test } from "bun:test";
import {
  boundedFetch,
  HTML_CAP_BYTES,
  isPrivateAddress,
  readBodyCapped,
  readHtmlCapped,
} from "./bounded-fetch";

const publicDns = async () => ["93.184.216.34"];

/** A fake fetch that records every URL it's asked for and replays scripted responses. */
function scriptedFetch(routes: Record<string, Response | (() => Response)>) {
  const calls: string[] = [];
  const fn = ((input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input.toString();
    calls.push(url);
    const route = routes[url];
    if (!route) return Promise.resolve(new Response("not found", { status: 404 }));
    return Promise.resolve(typeof route === "function" ? route() : route.clone());
  }) as unknown as typeof fetch;
  return { fn, calls };
}

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { location } });
}

test("follows a same-origin redirect when sameOriginOnly is set", async () => {
  const { fn, calls } = scriptedFetch({
    "http://127.0.0.1:3000/": redirect("/app"),
    "http://127.0.0.1:3000/app": new Response("ok"),
  });
  const res = await boundedFetch(fn, "http://127.0.0.1:3000/", {}, { sameOriginOnly: true });
  expect(await res.text()).toBe("ok");
  expect(calls).toEqual(["http://127.0.0.1:3000/", "http://127.0.0.1:3000/app"]);
});

test("does NOT follow a cross-origin redirect when sameOriginOnly is set", async () => {
  const { fn, calls } = scriptedFetch({
    "http://127.0.0.1:3000/": redirect("http://evil.example/"),
  });
  const res = await boundedFetch(fn, "http://127.0.0.1:3000/", {}, { sameOriginOnly: true });
  // Hands back the redirect rather than dialing the off-origin target.
  expect(res.status).toBe(302);
  expect(calls).toEqual(["http://127.0.0.1:3000/"]);
});

test("follows a cross-origin redirect when sameOriginOnly is off", async () => {
  const { fn, calls } = scriptedFetch({
    "http://x.test/": redirect("https://www.x.test/"),
    "https://www.x.test/": new Response("ok"),
  });
  const res = await boundedFetch(fn, "http://x.test/", {}, { resolveHost: publicDns });
  expect(await res.text()).toBe("ok");
  expect(calls).toEqual(["http://x.test/", "https://www.x.test/"]);
});

test("stops after maxHops on a redirect loop", async () => {
  const { fn, calls } = scriptedFetch({ "http://loop.test/": () => redirect("/") });
  // maxHops 2 → original + 2 follows = 3 fetches, then returns the last 302.
  const res = await boundedFetch(fn, "http://loop.test/", {}, { maxHops: 2 });
  expect(res.status).toBe(302);
  expect(calls).toHaveLength(3);
});

test("refuses to follow a non-http(s) redirect target", async () => {
  const { fn, calls } = scriptedFetch({ "http://x.test/": redirect("file:///etc/passwd") });
  const res = await boundedFetch(fn, "http://x.test/", {});
  expect(res.status).toBe(302);
  expect(calls).toEqual(["http://x.test/"]);
});

test("passes redirect:manual through to the underlying fetch", async () => {
  let seenRedirect: RequestInit["redirect"];
  const fn = ((_input: string, init?: RequestInit) => {
    seenRedirect = init?.redirect;
    return Promise.resolve(new Response("ok"));
  }) as unknown as typeof fetch;
  await boundedFetch(fn, "http://x.test/", { redirect: "follow" });
  expect(seenRedirect).toBe("manual");
});

const live = Bun.serve({
  port: 0,
  fetch(req) {
    const u = new URL(req.url);
    if (u.pathname === "/")
      return new Response(null, { status: 301, headers: { location: "/final" } });
    return new Response("<title>Final</title>", { headers: { "content-type": "text/html" } });
  },
});
afterAll(() => live.stop(true));

test("works against a real server with redirect:manual semantics", async () => {
  const res = await boundedFetch(
    fetch,
    `http://127.0.0.1:${live.port}/`,
    {},
    { sameOriginOnly: true },
  );
  expect(await res.text()).toContain("Final");
});

test("refuses every non-http(s) scheme on the first hop", async () => {
  const { fn, calls } = scriptedFetch({});
  for (const url of ["file:///etc/passwd", "ftp://x.test/", "data:text/plain,hi", "javascript:1"]) {
    await expect(boundedFetch(fn, url, {})).rejects.toThrow(/non-http/);
  }
  expect(calls).toEqual([]);
});

test("isPrivateAddress covers loopback, link-local, private and mapped forms", () => {
  for (const a of [
    "127.0.0.1",
    "127.9.9.9",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "0.0.0.0",
    "::1",
    "::",
    "fc00::1",
    "fd12::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "[::1]",
  ]) {
    expect(isPrivateAddress(a)).toBe(true);
  }
  for (const a of [
    "100.64.0.1", // Tailscale CGNAT
    "100.127.255.255",
    "198.18.0.1",
    "198.19.255.255",
    "192.0.0.8",
    "224.0.0.1",
    "239.255.255.250",
    "240.0.0.1",
    "255.255.255.255",
    "2002:c0a8:101::1", // 6to4
    "64:ff9b:1::1", // local-use NAT64
    "ff02::1",
    "2001:0:4136:e378:8000:63bf:3fff:fdd2", // Teredo
    "fec0::1", // deprecated site-local
    "feff::1",
  ]) {
    expect(isPrivateAddress(a)).toBe(true);
  }
  for (const a of [
    "100.63.255.255",
    "100.128.0.1",
    "198.17.0.1",
    "198.20.0.1",
    "192.0.1.1",
    "223.255.255.255",
  ]) {
    expect(isPrivateAddress(a)).toBe(false);
  }
  for (const a of ["8.8.8.8", "172.32.0.1", "172.15.0.1", "93.184.216.34", "2606:4700::1111"]) {
    expect(isPrivateAddress(a)).toBe(false);
  }
});

test("the user's own (first-hop) origin may be loopback", async () => {
  const { fn } = scriptedFetch({ "http://localhost:3000/": new Response("dev") });
  const res = await boundedFetch(fn, "http://localhost:3000/", {});
  expect(await res.text()).toBe("dev");
});

test("a redirect to another origin on a private literal IP is not followed", async () => {
  for (const target of [
    "http://127.0.0.1:8080/",
    "http://10.0.0.5/",
    "http://169.254.169.254/latest",
    "http://[::1]/",
    "http://192.168.1.1/",
  ]) {
    const { fn, calls } = scriptedFetch({ "https://x.test/": redirect(target) });
    const res = await boundedFetch(fn, "https://x.test/", {}, { resolveHost: publicDns });
    expect(res.status).toBe(302);
    expect(calls).toEqual(["https://x.test/"]);
  }
});

test("a public name that resolves to a private IP is refused on a redirect and a first hop", async () => {
  const dns = async (host: string) => (host === "evil.test" ? ["127.0.0.1"] : ["93.184.216.34"]);
  const { fn, calls } = scriptedFetch({ "https://x.test/": redirect("https://evil.test/") });
  const res = await boundedFetch(fn, "https://x.test/", {}, { resolveHost: dns });
  expect(res.status).toBe(302);
  expect(calls).toEqual(["https://x.test/"]);
  // As an untrusted first hop (icon on another origin) it throws.
  await expect(
    boundedFetch(
      fn,
      "https://evil.test/i.png",
      {},
      { resolveHost: dns, trustedOrigin: "https://x.test" },
    ),
  ).rejects.toThrow(/private/);
  // A DNS failure fails closed.
  const failing = async () => {
    throw new Error("nxdomain");
  };
  await expect(
    boundedFetch(fn, "https://nx.test/", {}, { resolveHost: failing, trustedOrigin: "" }),
  ).rejects.toThrow();
});

test("readBodyCapped stops at the cap and reports truncation", async () => {
  const big = new Response(new Uint8Array(200 * 1024).fill(97));
  const { bytes, truncated } = await readBodyCapped(big, 1000);
  expect(bytes.byteLength).toBe(1000);
  expect(truncated).toBe(true);
  const small = await readBodyCapped(new Response("hello"), 1000);
  expect(small.truncated).toBe(false);
  expect(new TextDecoder().decode(small.bytes)).toBe("hello");
});

test("readHtmlCapped reads at most 64 KB", async () => {
  const text = await readHtmlCapped(new Response("a".repeat(HTML_CAP_BYTES * 3)));
  expect(text.length).toBe(HTML_CAP_BYTES);
});
