import { expect, test } from "bun:test";
import { type HistoryEntry, isHttpUrl, type ServiceStatus, type ShortcutView } from "@shared";
import { nameContains, rankSearch, resolveSearch, sanitizeNeedle } from "./search";

test("passes through inputs that already carry a scheme", () => {
  expect(resolveSearch("https://example.com/x")).toEqual({
    kind: "url",
    url: "https://example.com/x",
  });
  expect(resolveSearch("http://localhost:5050").kind).toBe("url");
});

test("treats bare hosts as URLs and prefixes https", () => {
  expect(resolveSearch("github.com")).toEqual({ kind: "url", url: "https://github.com" });
  expect(resolveSearch("example.co.uk/pricing").url).toBe("https://example.co.uk/pricing");
  expect(resolveSearch("192.168.1.10:8080/admin").url).toBe("https://192.168.1.10:8080/admin");
});

test("treats word-like input as a Google query", () => {
  expect(resolveSearch("weather")).toEqual({
    kind: "query",
    url: "https://www.google.com/search?q=weather",
  });
  expect(resolveSearch("how to center a div").kind).toBe("query");
  // A dotted token with a space is still a query, not a host.
  expect(resolveSearch("claude 3.5 sonnet").kind).toBe("query");
});

test("trims and URL-encodes query input", () => {
  expect(resolveSearch("  c++ tutorial  ").url).toBe(
    "https://www.google.com/search?q=c%2B%2B%20tutorial",
  );
});

// --- rankSearch ---

const NOW = Date.UTC(2026, 9, 31);
const DAY = 24 * 60 * 60 * 1000;

function sc(id: string, name: string, target: string, category = "General"): ShortcutView {
  return { id, kind: "url", target, category, pinned: false, name };
}

function entry(
  kind: HistoryEntry["kind"],
  value: string,
  daysAgo: number,
  count = 1,
): HistoryEntry {
  return { kind, value, visits: [NOW - daysAgo * DAY], count };
}

const SHORTCUTS = [
  sc("gh", "GitHub", "https://github.com", "Dev"),
  sc("fg", "Figma", "https://www.figma.com", "Design"),
  sc("nt", "Notion", "https://notion.so", "Work"),
];

test("shortcuts come before history", () => {
  const history = [entry("search", "github actions cache", 1)];
  const r = rankSearch("github", SHORTCUTS, history, NOW);
  expect(r.shortcuts.map((s) => s.id)).toEqual(["gh"]);
  expect(r.history).toEqual([{ kind: "search", value: "github actions cache" }]);
});

test("a one character typo still finds the shortcut", () => {
  expect(rankSearch("gthub", SHORTCUTS, [], NOW).shortcuts.map((s) => s.id)).toEqual(["gh"]);
  expect(rankSearch("fgima", SHORTCUTS, [], NOW).shortcuts.map((s) => s.id)).toEqual(["fg"]);
});

test("matches on target host and category", () => {
  expect(rankSearch("notion.so", SHORTCUTS, [], NOW).shortcuts.map((s) => s.id)).toEqual(["nt"]);
  expect(rankSearch("design", SHORTCUTS, [], NOW).shortcuts.map((s) => s.id)).toEqual(["fg"]);
});

test("equal matches order by shortcut frecency", () => {
  const two = [
    sc("a", "Docs Alpha", "https://a.example"),
    sc("b", "Docs Beta", "https://b.example"),
  ];
  const history = [entry("shortcut", "a", 60), entry("shortcut", "b", 1, 5)];
  expect(rankSearch("docs", two, history, NOW).shortcuts.map((s) => s.id)).toEqual(["b", "a"]);
});

test("a prefix match beats a higher-frecency mid-word match", () => {
  const two = [sc("a", "Videogame", "https://a.example"), sc("b", "Game", "https://b.example")];
  const history = [entry("shortcut", "a", 0, 50)];
  expect(rankSearch("gam", two, history, NOW).shortcuts[0].id).toBe("b");
});

test("history orders by frecency", () => {
  const history = [entry("search", "rust book old", 90), entry("search", "rust book new", 1, 3)];
  expect(rankSearch("rust", [], history, NOW).history.map((h) => h.value)).toEqual([
    "rust book new",
    "rust book old",
  ]);
});

test("drops history URLs that a shortcut already covers (url or host)", () => {
  const history = [
    entry("url", "https://github.com/", 1),
    entry("url", "https://github.com/foo/bar", 1),
    entry("url", "https://gitlab.com/foo", 1),
  ];
  const r = rankSearch("git", SHORTCUTS, history, NOW);
  expect(r.history.map((h) => h.value)).toEqual(["https://gitlab.com/foo"]);
});

test("caps shortcuts at 6 and history at 4, ignoring shortcut-kind entries in history", () => {
  const many = Array.from({ length: 10 }, (_, i) =>
    sc(`s${i}`, `Tool ${i}`, `https://t${i}.example`),
  );
  const history = [
    ...Array.from({ length: 8 }, (_, i) => entry("search", `tool query ${i}`, i)),
    entry("shortcut", "tool-id", 0),
  ];
  const r = rankSearch("tool", many, history, NOW);
  expect(r.shortcuts).toHaveLength(6);
  expect(r.history).toHaveLength(4);
  expect(r.history.every((h) => h.kind !== ("shortcut" as string))).toBe(true);
});

test("an empty query returns nothing", () => {
  expect(rankSearch("", SHORTCUTS, [entry("search", "x", 0)], NOW)).toEqual({
    shortcuts: [],
    services: [],
    history: [],
  });
  expect(rankSearch("   ", SHORTCUTS, [], NOW).shortcuts).toEqual([]);
});

test("a leading dash is not negation: -x does not list every shortcut", () => {
  const r = rankSearch("-x", SHORTCUTS, [], NOW);
  expect(r.shortcuts).toEqual([]);
  expect(rankSearch("-", SHORTCUTS, [], NOW).shortcuts).toEqual([]);
  expect(rankSearch("-github", SHORTCUTS, [], NOW).shortcuts.map((s) => s.id)).toEqual(["gh"]);
  expect(sanitizeNeedle("--a -b c-d")).toBe("a b c-d");
});

test("c++ matches only shortcuts that really contain it", () => {
  const list = [sc("cpp", "C++ Reference", "https://cppreference.com"), ...SHORTCUTS];
  const q = rankSearch("c++", list, [], NOW).shortcuts;
  expect(q[0].id).toBe("cpp");
  expect(nameContains(SHORTCUTS[0], "c++")).toBe(false);
  expect(nameContains(list[0], "c++")).toBe(true);
});

test("history rows with a non-http protocol are dropped", () => {
  const history = [
    entry("url", "javascript:alert(1)//example", 0),
    entry("url", "file:///etc/example", 0),
    entry("url", "https://example.org/ok", 0),
  ];
  expect(rankSearch("example", [], history, NOW).history.map((h) => h.value)).toEqual([
    "https://example.org/ok",
  ]);
  expect(isHttpUrl("http://a.b")).toBe(true);
  expect(isHttpUrl("javascript:alert(1)")).toBe(false);
  expect(isHttpUrl("not a url")).toBe(false);
});

test("only http(s) schemes navigate: every other scheme is a web search", () => {
  for (const input of [
    "javascript://%0aalert(1)",
    "javascript://example.com/%0aalert(1)",
    "data://text/html,hi",
    "file:///etc/passwd",
    "ftp://example.com",
    "vbscript://x",
  ]) {
    const r = resolveSearch(input);
    expect(r.kind).toBe("query");
    expect(r.url).toStartWith("https://www.google.com/search?q=");
  }
  expect(resolveSearch("HTTPS://Example.com").kind).toBe("url");
});

test("local hosts open over http, other bare hosts over https", () => {
  expect(resolveSearch("localhost:3000").url).toBe("http://localhost:3000");
  expect(resolveSearch("127.0.0.1:8080/x").url).toBe("http://127.0.0.1:8080/x");
  expect(resolveSearch("printer.local").url).toBe("http://printer.local");
  expect(resolveSearch("example.com").url).toBe("https://example.com");
});

test("an initials match finds a multi-word shortcut", () => {
  const hn: ShortcutView = {
    id: "hn",
    kind: "url",
    target: "https://news.ycombinator.com",
    category: "Reading",
    pinned: false,
    name: "Hacker News",
  };
  expect(rankSearch("hn", [hn], [], NOW).shortcuts.map((s) => s.id)).toEqual(["hn"]);
});

test("running and pinned web services match by name and port, below shortcuts", () => {
  const svc = (port: number, name: string, extra: Partial<ServiceStatus> = {}): ServiceStatus => ({
    port,
    name,
    online: true,
    pinned: false,
    autoDiscovered: true,
    http: true,
    ...extra,
  });
  const services = [
    svc(3000, "Vite dev"),
    svc(5432, "Vite db", { http: false }),
    svc(4000, "Vite old", { online: false }),
    svc(4001, "Vite pinned", { online: false, pinned: true }),
  ];
  const r = rankSearch("vite", [], [], NOW, services);
  expect(r.services.map((s) => s.port).sort()).toEqual([3000, 4001]);
  expect(rankSearch("3000", [], [], NOW, services).services.map((s) => s.port)).toEqual([3000]);
});
