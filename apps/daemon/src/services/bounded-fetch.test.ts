import { afterAll, expect, test } from "bun:test";
import { boundedFetch } from "./bounded-fetch";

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
  const res = await boundedFetch(fn, "http://x.test/", {});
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
