import { afterAll, expect, test } from "bun:test";
import {
  extractIcon,
  extractTitle,
  fetchServiceMeta,
  parseLsofListening,
  probePort,
} from "./port-probe";

// A representative `lsof -iTCP -sTCP:LISTEN -P -n` dump: a header row, a process
// listening on both IPv4 and IPv6 (one port, two rows), `*`- and `[::1]`-bound
// forms, a non-LISTEN line that the `-sTCP:LISTEN` filter wouldn't emit but we
// guard against anyway, and a blank line.
const SAMPLE = `COMMAND     PID      USER   FD   TYPE             DEVICE SIZE/OFF NODE NAME
node      12345  luke    23u  IPv4 0xabc      0t0  TCP 127.0.0.1:3000 (LISTEN)
node      12345  luke    24u  IPv6 0xdef      0t0  TCP [::1]:3000 (LISTEN)
postgres    678  luke     5u  IPv4 0x111      0t0  TCP *:5432 (LISTEN)
Spotify     999  luke     8u  IPv4 0x222      0t0  TCP 127.0.0.1:7768 (LISTEN)
ssh          50  luke     3u  IPv4 0x333      0t0  TCP 127.0.0.1:22 (ESTABLISHED)
`;

test("parseLsofListening dedupes by port, keeps the command, and sorts ascending", () => {
  const ports = parseLsofListening(SAMPLE);
  expect(ports).toEqual([
    { port: 3000, command: "node" },
    { port: 5432, command: "postgres" },
    { port: 7768, command: "Spotify" },
  ]);
});

test("parseLsofListening ignores the header, blanks, and non-LISTEN rows", () => {
  expect(parseLsofListening("")).toEqual([]);
  expect(parseLsofListening("COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME\n")).toEqual([]);
  // An ESTABLISHED connection on its own must not be reported as listening.
  const established = "ssh 50 luke 3u IPv4 0x333 0t0 TCP 127.0.0.1:22 (ESTABLISHED)\n";
  expect(parseLsofListening(established)).toEqual([]);
});

test("parseLsofListening decodes escaped spaces in un-truncated command names", () => {
  // With `+c 0`, names keep their `\x20`-escaped spaces as a single token.
  const escaped =
    "Adobe\\x20Desktop\\x20Service 1798 luke 32u IPv4 0xf 0t0 TCP 127.0.0.1:15292 (LISTEN)\n";
  expect(parseLsofListening(escaped)).toEqual([{ port: 15292, command: "Adobe Desktop Service" }]);
});

test("parseLsofListening rejects out-of-range ports", () => {
  const bad =
    "x 1 luke 3u IPv4 0x0 0t0 TCP *:0 (LISTEN)\ny 2 luke 4u IPv4 0x0 0t0 TCP *:70000 (LISTEN)\n";
  expect(parseLsofListening(bad)).toEqual([]);
});

test("extractTitle pulls and trims the document title, else undefined", () => {
  expect(extractTitle("<html><head><title>My App</title></head></html>")).toBe("My App");
  expect(extractTitle("<title>  spaced  </title>")).toBe("spaced");
  expect(extractTitle('<title lang="en">Attr</title>')).toBe("Attr");
  expect(extractTitle("<title></title>")).toBeUndefined();
  expect(extractTitle("<p>no title here</p>")).toBeUndefined();
});

test("extractIcon resolves the rel-icon href, falling back to /favicon.ico", () => {
  const base = "http://127.0.0.1:3000/";
  expect(extractIcon('<link rel="icon" href="/static/fav.png">', base)).toBe(
    "http://127.0.0.1:3000/static/fav.png",
  );
  expect(extractIcon('<link rel="shortcut icon" href="https://cdn.example/x.ico">', base)).toBe(
    "https://cdn.example/x.ico",
  );
  expect(extractIcon("<head></head>", base)).toBe("http://127.0.0.1:3000/favicon.ico");
});

// probePort against a real socket: a live server connects, a closed port refuses.
const server = Bun.serve({ port: 0, fetch: () => new Response("ok") });
afterAll(() => server.stop(true));

test("probePort resolves true for a listening port", async () => {
  const { port } = server;
  if (port === undefined) throw new Error("server has no port");
  expect(await probePort(port, 500)).toBe(true);
});

test("probePort resolves false for a closed port", async () => {
  const closed = Bun.serve({ port: 0, fetch: () => new Response("ok") });
  const { port } = closed;
  closed.stop(true);
  if (port === undefined) throw new Error("server has no port");
  expect(await probePort(port, 500)).toBe(false);
});

test("probePort does not dial IPv6 when IPv4 connects", async () => {
  const dialed: string[] = [];
  const connectFn = async (host: string) => {
    dialed.push(host);
    return host === "127.0.0.1"; // v4 up
  };
  expect(await probePort(3000, 500, connectFn)).toBe(true);
  expect(dialed).toEqual(["127.0.0.1"]); // never reached ::1
});

test("probePort falls back to IPv6 when IPv4 refuses", async () => {
  const dialed: string[] = [];
  const connectFn = async (host: string) => {
    dialed.push(host);
    return host === "::1"; // v6-only service
  };
  expect(await probePort(3000, 500, connectFn)).toBe(true);
  expect(dialed).toEqual(["127.0.0.1", "::1"]);
});

test("extractTitle and extractIcon stay linear on a 440 KB pathological input", () => {
  const inputs = [
    `<link rel="icon" ${"x ".repeat(220_000)}`, // unterminated tag
    `<link ${'rel="a" '.repeat(55_000)}`,
    "<link rel=icon".repeat(30_000),
    `<title ${"<".repeat(440_000)}`,
    "<link ".repeat(73_000),
    `<a ${'"'.repeat(440_000)}`,
  ];
  for (const html of inputs) {
    expect(html.length).toBeGreaterThan(400_000);
    const start = performance.now();
    extractTitle(html);
    extractIcon(html, "https://x.test/");
    // A quadratic scan of 440 KB takes seconds; 250 ms leaves room for slow CI runners.
    expect(performance.now() - start).toBeLessThan(250);
  }
});

test("extractTitle and extractIcon handle attribute order, quotes and case", () => {
  expect(extractTitle("<HTML><TITLE lang=en> Hi </TITLE>")).toBe("Hi");
  expect(extractIcon('<link href="/a.png" rel="shortcut icon" type=x>', "https://x.test/p")).toBe(
    "https://x.test/a.png",
  );
  expect(extractIcon("<link rel=icon href=/b.png>", "https://x.test/")).toBe(
    "https://x.test/b.png",
  );
  expect(extractIcon('<link rel="stylesheet" href="/s.css">', "https://x.test/")).toBe(
    "https://x.test/favicon.ico",
  );
});

test("fetchServiceMeta reads only 64 KB of the page", async () => {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () =>
      new Response(`<title>Early</title>${"a".repeat(300_000)}<link rel="icon" href="/late.png">`, {
        headers: { "content-type": "text/html" },
      }),
  });
  try {
    const meta = await fetchServiceMeta(server.port ?? 0);
    expect(meta.title).toBe("Early");
    expect(meta.icon).toBe(`http://127.0.0.1:${server.port}/favicon.ico`); // past the cap, not seen
  } finally {
    server.stop(true);
  }
});

test("extractTitle keeps the part before the first separator", () => {
  const t = (s: string) => extractTitle(`<title>${s}</title>`);
  expect(t("GitHub · Change is constant. GitHub keeps you ahead. · GitHub")).toBe("GitHub");
  expect(t("Inbox | Mail")).toBe("Inbox");
  expect(t("Docs - Guide")).toBe("Docs");
  expect(t("Docs – Guide")).toBe("Docs");
  expect(t("Docs — Guide")).toBe("Docs");
  expect(t("Dashboard: Overview")).toBe("Dashboard");
  expect(t("Vite + React")).toBe("Vite + React");
  expect(t("A | Long tagline")).toBe("A | Long tagline"); // first part under 2 chars: keep all
});

test("fetchServiceMeta sets http for any HTTP answer, even without HTML", async () => {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Response("{}", { headers: { "content-type": "application/json" } }),
  });
  try {
    expect((await fetchServiceMeta(server.port ?? 0)).http).toBe(true);
  } finally {
    server.stop(true);
  }
  const web = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Response("<title>Web</title>", { headers: { "content-type": "text/html" } }),
  });
  try {
    expect(await fetchServiceMeta(web.port ?? 0)).toMatchObject({ http: true, title: "Web" });
  } finally {
    web.stop(true);
  }
  expect((await fetchServiceMeta(1)).http).toBeUndefined(); // nothing listens: no HTTP answer
});
