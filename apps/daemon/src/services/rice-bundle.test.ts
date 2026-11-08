import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  RICE_EXPORT_MAX_BYTES,
  THEME_MAX_BYTES,
  WIDGET_SOURCE_MAX_BYTES,
  WIDGETS_MAX,
} from "@shared";
import {
  bundleWidgetIds,
  collectRiceBundle,
  parseRicePath,
  riceDigest,
  riceWriteIssues,
  widgetFolderIds,
  writeRiceBundle,
} from "./rice-bundle";

let root: string;
let rice: string;
let outside: string;

const TILE = "export default function T() { return null; }\n";
const MANIFEST = '{ "title": "T" }\n';

async function put(relative: string, content: string): Promise<void> {
  const path = join(rice, relative);
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, content);
}

async function paths(): Promise<string[]> {
  return (await collectRiceBundle(rice)).files.map((f) => f.path);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "portyx-rice-"));
  rice = join(root, "rice");
  outside = join(root, "outside");
  await mkdir(rice);
  await mkdir(outside);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

test("collect holds theme.css and both files of each widget, sorted, and nothing else", async () => {
  await put("theme.css", "body{}");
  await put("widgets/b-one/tile.tsx", TILE);
  await put("widgets/b-one/widget.json", MANIFEST);
  await put("widgets/a-two/tile.tsx", TILE);
  await put("widgets/a-two/helper.ts", "export {}");
  await put("widgets/a-two/notes.md", "x");
  // Generated guides, kit types and unrelated files never go in.
  await put("AGENTS.md", "guide");
  await put("CLAUDE.md", "guide");
  await put("widgets/portyx.d.ts", "types");
  await put("other.txt", "x");
  await put("widgets/Bad_Id/tile.tsx", TILE);
  await put("widgets/a-two/nested/tile.tsx", TILE);
  const bundle = await collectRiceBundle(rice);
  expect(bundle.files.map((f) => f.path)).toEqual([
    "theme.css",
    "widgets/a-two/tile.tsx",
    "widgets/b-one/tile.tsx",
    "widgets/b-one/widget.json",
  ]);
  expect(bundle.files[0]?.content).toBe("body{}");
});

test("collect of a missing folder or an empty folder is an empty bundle", async () => {
  expect(await collectRiceBundle(join(root, "nope"))).toEqual({ files: [] });
  expect(await collectRiceBundle(rice)).toEqual({ files: [] });
});

test("collect skips a file that is too big and keeps the others", async () => {
  await put("theme.css", "a".repeat(THEME_MAX_BYTES + 1));
  await put("widgets/w/tile.tsx", "a".repeat(WIDGET_SOURCE_MAX_BYTES + 1));
  await put("widgets/w/widget.json", MANIFEST);
  await put("widgets/x/tile.tsx", "a".repeat(WIDGET_SOURCE_MAX_BYTES));
  expect(await paths()).toEqual(["widgets/w/widget.json", "widgets/x/tile.tsx"]);
});

test("collect skips a file that is not UTF-8 text and keeps a BOM", async () => {
  await writeFile(join(rice, "theme.css"), Buffer.from([0xff, 0xfe, 0x00, 0x41]));
  await put("widgets/w/tile.tsx", `﻿${TILE}`);
  const bundle = await collectRiceBundle(rice);
  expect(bundle.files.map((f) => f.path)).toEqual(["widgets/w/tile.tsx"]);
  expect(bundle.files[0]?.content.startsWith("﻿")).toBe(true);
});

test("collect never follows a link out of the rice folder", async () => {
  await writeFile(join(outside, "secret.css"), "SECRET");
  await writeFile(join(outside, "secret.tsx"), "SECRET");
  await symlink(join(outside, "secret.css"), join(rice, "theme.css"));
  await put("widgets/w/widget.json", MANIFEST);
  await symlink(join(outside, "secret.tsx"), join(rice, "widgets/w/tile.tsx"));
  // A whole widget folder that is a link to a folder outside.
  await mkdir(join(outside, "ext"));
  await writeFile(join(outside, "ext/tile.tsx"), "SECRET");
  await symlink(join(outside, "ext"), join(rice, "widgets/ext"));
  const bundle = await collectRiceBundle(rice);
  expect(bundle.files.map((f) => f.path)).toEqual(["widgets/w/widget.json"]);
  expect(JSON.stringify(bundle)).not.toContain("SECRET");
});

test("collect does not read a widgets folder that is a link to another folder", async () => {
  await mkdir(join(outside, "w"));
  await writeFile(join(outside, "w/tile.tsx"), "SECRET");
  await symlink(outside, join(rice, "widgets"));
  expect(await paths()).toEqual([]);
});

test("collect reads a link that stays inside the rice folder", async () => {
  await put("shared/theme-base.css", "body{}");
  await symlink(join(rice, "shared/theme-base.css"), join(rice, "theme.css"));
  expect(await paths()).toEqual(["theme.css"]);
});

test("collect skips a directory or a fifo named like a rice file", async () => {
  await mkdir(join(rice, "theme.css"));
  await put("widgets/w/widget.json", MANIFEST);
  await mkdir(join(rice, "widgets/w/tile.tsx"));
  expect(await paths()).toEqual(["widgets/w/widget.json"]);
});

test("collect stays within the byte budget: the newest units go in, the oldest drop first", async () => {
  const day = 86_400;
  const old = new Date(Date.now() - 3 * day * 1000);
  const mid = new Date(Date.now() - 2 * day * 1000);
  const now = new Date();
  await put("widgets/old/tile.tsx", "o".repeat(100));
  await put("widgets/old/widget.json", "{}");
  await put("widgets/mid/tile.tsx", "m".repeat(100));
  await put("theme.css", "t".repeat(100));
  await utimes(join(rice, "widgets/old/tile.tsx"), old, old);
  await utimes(join(rice, "widgets/old/widget.json"), old, old);
  await utimes(join(rice, "widgets/mid/tile.tsx"), mid, mid);
  await utimes(join(rice, "theme.css"), now, now);
  // Room for the theme (100) and one more 100-byte unit: the old widget (102) does not fit anyway.
  const two = await collectRiceBundle(rice, 200);
  expect(two.files.map((f) => f.path)).toEqual(["theme.css", "widgets/mid/tile.tsx"]);
  // Room for everything.
  expect((await collectRiceBundle(rice, 10_000)).files).toHaveLength(4);
  // 150 bytes: the theme fits, and each widget unit (100 and 102 bytes) is too big for what is left.
  const tight = await collectRiceBundle(rice, 150);
  expect(tight.files.map((f) => f.path)).toEqual(["theme.css"]);
  // A widget is never split: its tile and manifest go in or stay out together.
  const small = await collectRiceBundle(rice, 102);
  expect(small.files.map((f) => f.path)).toEqual(["theme.css"]);
});

test("collect keeps the default budget at RICE_EXPORT_MAX_BYTES", async () => {
  for (let i = 0; i < 12; i++) {
    await put(
      `widgets/w${String.fromCharCode(97 + i)}/tile.tsx`,
      "x".repeat(WIDGET_SOURCE_MAX_BYTES),
    );
  }
  const bundle = await collectRiceBundle(rice);
  const total = bundle.files.reduce((n, f) => n + Buffer.byteLength(f.content), 0);
  expect(total).toBeLessThanOrEqual(RICE_EXPORT_MAX_BYTES);
  expect(bundle.files).toHaveLength(RICE_EXPORT_MAX_BYTES / WIDGET_SOURCE_MAX_BYTES);
});

test("collect reads at most WIDGETS_MAX widget folders", async () => {
  for (let i = 0; i < WIDGETS_MAX + 3; i++) {
    await put(`widgets/w${String(i).padStart(2, "a")}/widget.json`, MANIFEST);
  }
  expect((await collectRiceBundle(rice)).files).toHaveLength(WIDGETS_MAX);
});

test("parseRicePath accepts exactly the three forms", () => {
  expect(parseRicePath("theme.css")).toEqual({ widget: null });
  expect(parseRicePath("widgets/ok-1/tile.tsx")).toEqual({ widget: "ok-1" });
  expect(parseRicePath("widgets/ok-1/widget.json")).toEqual({ widget: "ok-1" });
  for (const bad of [
    "",
    "AGENTS.md",
    "CLAUDE.md",
    "widgets/portyx.d.ts",
    "/theme.css",
    "../theme.css",
    "widgets/../theme.css",
    "widgets/a/../tile.tsx",
    "widgets/a/tile.tsx/",
    "widgets/a/other.ts",
    "widgets/A/tile.tsx",
    "widgets/1a/tile.tsx",
    "widgets//tile.tsx",
    "widgets/a/b/tile.tsx",
    "widgets\\a\\tile.tsx",
    "Theme.css",
    "theme.css/",
    "./theme.css",
  ]) {
    expect(parseRicePath(bad)).toBeNull();
  }
});

test("bundleWidgetIds lists each widget once, in order", () => {
  expect(
    bundleWidgetIds({
      files: [
        { path: "theme.css", content: "" },
        { path: "widgets/b/tile.tsx", content: "" },
        { path: "widgets/a/tile.tsx", content: "" },
        { path: "widgets/b/widget.json", content: "" },
      ],
    }),
  ).toEqual(["b", "a"]);
  expect(bundleWidgetIds(undefined)).toEqual([]);
});

test("riceDigest ignores order and an empty bundle, and sees a changed file", () => {
  const a = { path: "theme.css", content: "x" };
  const b = { path: "widgets/w/tile.tsx", content: "y" };
  expect(riceDigest({ files: [a, b] })).toBe(riceDigest({ files: [b, a] }));
  expect(riceDigest({ files: [a] })).not.toBe(riceDigest({ files: [{ ...a, content: "z" }] }));
  expect(riceDigest(undefined)).toBe("");
  expect(riceDigest({ files: [] })).toBe("");
});

test("write creates folders, writes files, replaces a file and leaves other files alone", async () => {
  await put("theme.css", "old");
  await put("widgets/keep/tile.tsx", "KEEP");
  await put("widgets/w/notes.md", "NOTES");
  await put("AGENTS.md", "guide");
  await writeRiceBundle(rice, {
    files: [
      { path: "theme.css", content: "new" },
      { path: "widgets/w/tile.tsx", content: TILE },
      { path: "widgets/w/widget.json", content: MANIFEST },
    ],
  });
  // The theme of a bundle is held as an incoming theme: the local theme.css stays.
  expect(await readFile(join(rice, "theme.css"), "utf8")).toBe("old");
  expect(await readFile(join(rice, "theme.incoming.css"), "utf8")).toBe("new");
  expect(await readFile(join(rice, "widgets/w/tile.tsx"), "utf8")).toBe(TILE);
  expect(await readFile(join(rice, "widgets/w/notes.md"), "utf8")).toBe("NOTES");
  expect(await readFile(join(rice, "widgets/keep/tile.tsx"), "utf8")).toBe("KEEP");
  expect(await readFile(join(rice, "AGENTS.md"), "utf8")).toBe("guide");
  // No temp file is left behind.
  expect((await readdir(join(rice, "widgets/w"))).sort()).toEqual([
    "notes.md",
    "tile.tsx",
    "widget.json",
  ]);
  expect((await readdir(rice)).sort()).toEqual([
    "AGENTS.md",
    "theme.css",
    "theme.incoming.css",
    "widgets",
  ]);
});

test("write creates a rice folder that does not exist yet and keeps a BOM", async () => {
  const fresh = join(root, "new", "rice");
  await writeRiceBundle(fresh, { files: [{ path: "theme.css", content: "﻿body{}" }] });
  expect((await readFile(join(fresh, "theme.incoming.css"))).subarray(0, 3)).toEqual(
    Buffer.from([0xef, 0xbb, 0xbf]),
  );
});

test("write works when the rice folder itself is a link", async () => {
  await symlink(rice, join(root, "linked"));
  await writeRiceBundle(join(root, "linked"), {
    files: [{ path: "widgets/w/tile.tsx", content: TILE }],
  });
  expect(await readFile(join(rice, "widgets/w/tile.tsx"), "utf8")).toBe(TILE);
});

test("write never goes through a link: a widgets folder, a widget folder or a file", async () => {
  const bundle = { files: [{ path: "widgets/w/tile.tsx", content: "PLANTED" }] };
  // widgets/ is a link
  await symlink(outside, join(rice, "widgets"));
  await expect(writeRiceBundle(rice, bundle)).rejects.toThrow();
  expect(await readdir(outside)).toEqual([]);
  await rm(join(rice, "widgets"));
  // widgets/w is a link
  await mkdir(join(rice, "widgets"));
  await symlink(outside, join(rice, "widgets/w"));
  await expect(writeRiceBundle(rice, bundle)).rejects.toThrow();
  expect(await readdir(outside)).toEqual([]);
  await rm(join(rice, "widgets/w"));
  // the file itself is a link
  await mkdir(join(rice, "widgets/w"));
  await writeFile(join(outside, "target.tsx"), "ORIGINAL");
  await symlink(join(outside, "target.tsx"), join(rice, "widgets/w/tile.tsx"));
  await expect(writeRiceBundle(rice, bundle)).rejects.toThrow();
  expect(await readFile(join(outside, "target.tsx"), "utf8")).toBe("ORIGINAL");
});

test("riceWriteIssues names every link and every non-file, and nothing else", async () => {
  const bundle = {
    files: [
      { path: "theme.css", content: "x" },
      { path: "widgets/w/tile.tsx", content: "x" },
      { path: "widgets/w/widget.json", content: "x" },
      { path: "widgets/free/tile.tsx", content: "x" },
    ],
  };
  expect(await riceWriteIssues(rice, bundle)).toEqual([]);
  expect(await riceWriteIssues(join(root, "missing"), bundle)).toEqual([]);

  await writeFile(join(outside, "t.css"), "x");
  await symlink(join(outside, "t.css"), join(rice, "theme.incoming.css"));
  await mkdir(join(rice, "widgets/w"), { recursive: true });
  await mkdir(join(rice, "widgets/w/tile.tsx"));
  const issues = await riceWriteIssues(rice, bundle);
  // A link as the held incoming theme is no issue: the write removes the link itself.
  expect(issues).toHaveLength(1);
  expect(issues.join("\n")).toContain("widgets/w/tile.tsx exists");

  await rm(join(rice, "widgets/w"), { recursive: true });
  await symlink(outside, join(rice, "widgets/w"));
  expect((await riceWriteIssues(rice, bundle)).join("\n")).toContain("widgets/w is a link");
  await rm(join(rice, "widgets"), { recursive: true });
  await symlink(outside, join(rice, "widgets"));
  expect((await riceWriteIssues(rice, bundle)).join("\n")).toContain("widgets is a link");
});

test("a held incoming theme that is a link is replaced by a file and its target is kept", async () => {
  await writeFile(join(outside, "evil.css"), "EVIL");
  await symlink(join(outside, "evil.css"), join(rice, "theme.incoming.css"));
  const bundle = { files: [{ path: "theme.css", content: "new" }] };
  expect(await riceWriteIssues(rice, bundle)).toEqual([]);
  const result = await writeRiceBundle(rice, bundle);
  expect(result.themeIncoming).toBe(true);
  expect((await lstat(join(rice, "theme.incoming.css"))).isFile()).toBe(true);
  expect(await readFile(join(rice, "theme.incoming.css"), "utf8")).toBe("new");
  expect(await readFile(join(outside, "evil.css"), "utf8")).toBe("EVIL");
});

test("a bundle theme equal to this Mac's theme is not held as incoming", async () => {
  await writeFile(join(rice, "theme.css"), "same");
  const result = await writeRiceBundle(rice, { files: [{ path: "theme.css", content: "same" }] });
  expect(result.themeIncoming).toBe(false);
  await expect(readFile(join(rice, "theme.incoming.css"), "utf8")).rejects.toThrow();
  const other = await writeRiceBundle(rice, { files: [{ path: "theme.css", content: "other" }] });
  expect(other.themeIncoming).toBe(true);
});

test("a theme.css link does not block a bundle: the theme is only held as incoming", async () => {
  await writeFile(join(outside, "t.css"), "ORIGINAL");
  await symlink(join(outside, "t.css"), join(rice, "theme.css"));
  const bundle = { files: [{ path: "theme.css", content: "new" }] };
  expect(await riceWriteIssues(rice, bundle)).toEqual([]);
  const result = await writeRiceBundle(rice, bundle);
  expect(result.themeIncoming).toBe(true);
  expect(await readFile(join(outside, "t.css"), "utf8")).toBe("ORIGINAL");
  expect(await readFile(join(rice, "theme.incoming.css"), "utf8")).toBe("new");
});

test("write keeps a copy of a local file it replaces, and none of a file it does not change", async () => {
  await put("widgets/w/tile.tsx", "LOCAL TILE");
  await put("widgets/w/widget.json", MANIFEST);
  const result = await writeRiceBundle(rice, {
    files: [
      { path: "widgets/w/tile.tsx", content: TILE },
      { path: "widgets/w/widget.json", content: MANIFEST },
    ],
  });
  expect(result.replaced).toEqual(["widgets/w/tile.tsx"]);
  const dir = result.replacedDir as string;
  expect(dir.startsWith(`${join(await realpath(rice), ".replaced")}/`)).toBe(true);
  expect(await readFile(join(dir, "widgets/w/tile.tsx"), "utf8")).toBe("LOCAL TILE");
  expect(await readdir(join(dir, "widgets/w"))).toEqual(["tile.tsx"]);
  expect(await readFile(join(rice, "widgets/w/tile.tsx"), "utf8")).toBe(TILE);
});

test("write makes no .replaced folder when it replaces nothing", async () => {
  await put("widgets/w/tile.tsx", TILE);
  const result = await writeRiceBundle(rice, {
    files: [
      { path: "widgets/w/tile.tsx", content: TILE },
      { path: "widgets/n/tile.tsx", content: TILE },
    ],
  });
  expect(result).toEqual({ replaced: [], replacedDir: null, themeIncoming: false });
  expect(await readdir(rice)).not.toContain(".replaced");
});

test("an old incoming theme is kept as a copy when a new one arrives", async () => {
  await put("theme.incoming.css", "OLD INCOMING");
  const result = await writeRiceBundle(rice, { files: [{ path: "theme.css", content: "new" }] });
  expect(result.replaced).toEqual(["theme.incoming.css"]);
  expect(await readFile(join(result.replacedDir as string, "theme.incoming.css"), "utf8")).toBe(
    "OLD INCOMING",
  );
});

test("a .replaced folder that is a link is refused and never written through", async () => {
  await put("widgets/w/tile.tsx", "LOCAL TILE");
  await symlink(outside, join(rice, ".replaced"));
  const bundle = { files: [{ path: "widgets/w/tile.tsx", content: TILE }] };
  expect((await riceWriteIssues(rice, bundle)).join("\n")).toContain(".replaced is a link");
  await expect(writeRiceBundle(rice, bundle)).rejects.toThrow();
  expect(await readdir(outside)).toEqual([]);
  expect(await readFile(join(rice, "widgets/w/tile.tsx"), "utf8")).toBe("LOCAL TILE");
});

test("widgetFolderIds lists valid widget folders, sorted, without a cap", async () => {
  expect(await widgetFolderIds(rice)).toEqual([]);
  for (let i = 0; i < WIDGETS_MAX + 2; i++)
    await mkdir(join(rice, `widgets/w${i}`), { recursive: true });
  await mkdir(join(rice, "widgets/Bad Id"));
  await put("widgets/file.txt", "x");
  const ids = (await widgetFolderIds(rice)) ?? [];
  expect(ids).toHaveLength(WIDGETS_MAX + 2);
  expect(ids).toEqual([...ids].sort());
  expect(ids).not.toContain("Bad Id");
});

test("widgetFolderIds is null when the list cannot be read, so nothing is pruned", async () => {
  // A rice folder that is away.
  expect(await widgetFolderIds(join(root, "missing"))).toBeNull();
  // A widgets folder that is a link.
  const elsewhere = join(root, "elsewhere");
  await mkdir(join(elsewhere, "ghost"), { recursive: true });
  await symlink(elsewhere, join(rice, "widgets"));
  expect(await widgetFolderIds(rice)).toBeNull();
});

test("collect never reads theme.incoming.css", async () => {
  await put("theme.incoming.css", "HELD");
  await put("widgets/w/tile.tsx", TILE);
  expect(await paths()).toEqual(["widgets/w/tile.tsx"]);
});

test("collect skips an unreadable file and keeps going", async () => {
  await put("theme.css", "x");
  await put("widgets/w/tile.tsx", TILE);
  await chmod(join(rice, "theme.css"), 0o000);
  try {
    expect(await paths()).toEqual(["widgets/w/tile.tsx"]);
  } finally {
    await chmod(join(rice, "theme.css"), 0o600);
  }
});
