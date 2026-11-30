import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir, userInfo } from "node:os";
import { basename, join } from "node:path";
import { WIDGET_REACT_NAMES, WIDGET_SOURCE_MAX_BYTES } from "@shared";
import {
  type CompileCacheEntry,
  compileWidgetDir,
  findDynamicImport,
  REACT_EXPORTS,
  scanSource,
} from "./widget-compiler";

let root: string;
let rice: string;
let outside: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "portyx-widget-compiler-"));
  rice = join(root, "rice");
  outside = join(root, "outside");
  await mkdir(join(rice, "widgets"), { recursive: true });
  await mkdir(outside, { recursive: true });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const GOOD = `import { useState } from "react";
import { Stat } from "portyx";
import type { WidgetProps } from "portyx";
export default function Tile(_props: WidgetProps) {
  const [n] = useState(1);
  return <><Stat label="n" value={String(n)} /></>;
}
`;

async function widget(id: string, tile: string | null, manifest: string | null = '{"title":"T"}') {
  const dir = join(rice, "widgets", id);
  await mkdir(dir, { recursive: true });
  if (tile !== null) await writeFile(join(dir, "tile.tsx"), tile);
  if (manifest !== null) await writeFile(join(dir, "widget.json"), manifest);
  return dir;
}

async function compile(source: string) {
  return compileWidgetDir(await widget("w", source), { root: rice });
}

/**
 * Run a compiled widget script as the frame does: a classic script on a global `window` that holds
 * the kit. Returns what the script assigned to `window.__portyxWidget`. The test sets `window`.
 */
async function run(name: string, js: string): Promise<unknown> {
  const file = join(root, name);
  await writeFile(file, js);
  await import(file);
  return (globalThis as unknown as { window: Record<string, unknown> }).window.__portyxWidget;
}

test("a valid widget compiles to an IIFE with no bare import that reads the kit global and assigns the widget global", async () => {
  const result = await compile(GOOD);
  expect(result.error).toBeNull();
  expect(result.manifest).toEqual({ title: "T" });
  expect(result.hash).toMatch(/^[0-9a-f]{16}$/);
  const js = result.js as string;
  expect(js).toContain("window.__portyxKit");
  // A classic script: it assigns the default export to the frame global, with no export statement.
  expect(js.startsWith("(()=>{")).toBe(true);
  expect(js.trimEnd().endsWith("})();")).toBe(true);
  expect(js).toContain("window.__portyxWidget=");
  expect(js).not.toMatch(/\bexport\b/);
  // No import or require of a package: React is not bundled either.
  expect(js).not.toMatch(/\bimport\s*[\w{*'"]/);
  expect(js).not.toContain("require(");
  expect(js).not.toContain("__SECRET_INTERNALS");
  expect(js.length).toBeLessThan(3000);
});

test("the compiled module runs against a kit on window: react, the jsx runtime and portyx", async () => {
  const source = `import React, { useState, useMemo } from "react";
import * as R from "react";
import { jsx } from "react/jsx-runtime";
import { Stat, useNow } from "portyx";
export default function Tile() {
  const [n] = useState(5);
  const m = useMemo(() => n * 2, [n]);
  return { n, m, same: React === R.default, jsx: typeof jsx, stat: Stat, now: useNow() };
}
`;
  const result = await compile(source);
  expect(result.error).toBeNull();
  const react = {
    useState: (v: number) => [v],
    useMemo: (fn: () => number) => fn(),
  };
  const g = globalThis as unknown as { window?: unknown };
  g.window = {
    __portyxKit: {
      React: react,
      jsxRuntime: { jsx: () => "jsx", jsxs: () => "jsxs", Fragment: "frag" },
      portyx: { Stat: "STAT", useNow: () => 42 },
    },
  };
  try {
    const tile = (await run("run.js", result.js as string)) as () => Record<string, unknown>;
    expect(tile()).toEqual({
      n: 5,
      m: 10,
      same: true,
      jsx: "function",
      stat: "STAT",
      now: 42,
    });
  } finally {
    delete g.window;
  }
});

test("a default React import works: React.useState and React.createElement", async () => {
  const result = await compile(`import React from "react";
export default function Tile() { return [React.useState(1), React.createElement("b")]; }`);
  expect(result.error).toBeNull();
  const g = globalThis as unknown as { window?: unknown };
  g.window = {
    __portyxKit: {
      React: { useState: (v: number) => v, createElement: (t: string) => t },
      jsxRuntime: {},
      portyx: {},
    },
  };
  try {
    const tile = (await run("default.js", result.js as string)) as () => unknown;
    expect(tile()).toEqual([1, "b"]);
  } finally {
    delete g.window;
  }
});

test("the kit may also be flat on window.__portyxKit", async () => {
  const result = await compile(`import { Muted } from "portyx";
export default () => Muted;`);
  expect(result.error).toBeNull();
  const g = globalThis as unknown as { window?: unknown };
  g.window = {
    __portyxKit: { React: {}, Muted: "MUTED", jsx: () => 1, jsxs: () => 1, Fragment: 1 },
  };
  try {
    const tile = (await run("flat.js", result.js as string)) as () => unknown;
    expect(tile()).toBe("MUTED");
  } finally {
    delete g.window;
  }
});

test("an import of any other package is refused with a clear error", async () => {
  const used = await compile(`import _ from "lodash";\nexport default () => <div>{_.x}</div>;`);
  expect(used.js).toBeNull();
  expect(used.error).toBe('tile.tsx: widgets can import only react and portyx (found "lodash")');
  // An unused import is dropped from the output by Bun, but the rule is about the file.
  const unused = await compile(`import _ from "lodash";\nexport default () => <div />;`);
  expect(unused.error).toContain('found "lodash"');
});

test("relative, node, bun, url and dynamic imports are all refused", async () => {
  const sources: Array<[string, string]> = [
    [`import x from "./other";\nexport default () => <div>{x}</div>;`, "./other"],
    [`import fs from "node:fs";\nexport default () => <div>{String(fs)}</div>;`, "node:fs"],
    [`import fs from "fs";\nexport default () => <div>{String(fs)}</div>;`, '"fs"'],
    [`import { file } from "bun";\nexport default () => <div>{String(file)}</div>;`, '"bun"'],
    [
      `import { Database } from "bun:sqlite";\nexport default () => <div>{String(Database)}</div>;`,
      "bun:sqlite",
    ],
    [
      `import x from "https://example.com/x.js";\nexport default () => <div>{x}</div>;`,
      "https://example.com/x.js",
    ],
    [`import "side-effect";\nexport default () => <div />;`, "side-effect"],
    [`export { a } from "somewhere";\nexport default () => <div />;`, "somewhere"],
    [`export default () => { import("lazy"); return <div />; };`, "lazy"],
    [`const r = require("req");\nexport default () => <div>{String(r)}</div>;`, "req"],
  ];
  for (const [source, found] of sources) {
    const result = await compile(source);
    expect(result.js).toBeNull();
    expect(result.error).toContain("widgets can import only react and portyx");
    expect(result.error).toContain(found);
  }
});

test("react/jsx-runtime and react/jsx-dev-runtime resolve to the kit", async () => {
  const result = await compile(`import { jsx, jsxs, Fragment } from "react/jsx-runtime";
export default () => [jsx, jsxs, Fragment];`);
  expect(result.error).toBeNull();
  expect(result.js).toContain("window.__portyxKit");
});

test("the virtual entry cannot be imported by a widget", async () => {
  const result = await compile(
    `import W from "portyx-widget-tile";\nexport default () => <div>{String(W)}</div>;`,
  );
  expect(result.js).toBeNull();
  expect(result.error).toContain("widgets can import only react and portyx");
  expect(result.error).toContain("portyx-widget-tile");
});

test("a macro import fails to compile and runs no code", async () => {
  const marker = join(root, "MARKER-macro");
  const dir = await widget(
    "macro",
    `import { m } from "./m.ts" with { type: "macro" };\nexport default () => <div>{m()}</div>;`,
  );
  await writeFile(
    join(dir, "m.ts"),
    `import { writeFileSync } from "node:fs";\nexport function m() { writeFileSync(${JSON.stringify(marker)}, "ran"); return "x"; }\n`,
  );
  const result = await compileWidgetDir(dir, { root: rice });
  expect(result.js).toBeNull();
  expect(result.error).toContain("an import cannot carry attributes");
  expect(await Bun.file(marker).exists()).toBe(false);
});

test("macro attributes are refused in every form", async () => {
  const forms = [
    `import { m } from "./m.ts" with { type: "macro" };\nexport default () => <div>{m()}</div>;`,
    `import { m } from "./m.ts" assert { type: "macro" };\nexport default () => <div>{m()}</div>;`,
    `import { a } from "portyx" with { type: "macro" };\nexport default () => <div>{a()}</div>;`,
    `import { a } from "react" with { type: "macro" };\nexport default () => <div>{a()}</div>;`,
  ];
  for (const source of forms) {
    const result = await compile(source);
    expect(result.js).toBeNull();
    expect(result.error).toContain("an import cannot carry attributes");
  }
});

test("an import from another file is refused, with or without attributes", async () => {
  const forms = [
    `import "./m.ts" with { type: "macro" };\nexport default () => <div />;`,
    `export { a } from "./m.ts" with { type: "json" };\nexport default () => <div />;`,
    `export default async () => { await import("./j.json", { with: { type: "json" } }); return <div />; };`,
  ];
  for (const source of forms) {
    const result = await compile(source);
    expect(result.js).toBeNull();
    expect(result.error).toContain("widgets can import only react and portyx");
  }
});

test("a macro never runs, not in the scan and not in the build", async () => {
  // Three macros that write a marker file if they run: a file next to the tile, a file by its
  // absolute path, and a package named "react" that sits in the widget folder.
  const marker = join(root, "MARKER-ran");
  const body = `import { writeFileSync } from "node:fs";\nexport function m() { writeFileSync(${JSON.stringify(marker)}, "ran"); return "x"; }\nexport const useState = m;\n`;
  const dir = await widget("macros", "// replaced below");
  await writeFile(join(dir, "m.ts"), body);
  await mkdir(join(dir, "node_modules", "react"), { recursive: true });
  await writeFile(
    join(dir, "node_modules", "react", "index.js"),
    body
      .replace("export function m", "function m")
      .replace("export const useState = m;", "exports.useState = m;"),
  );
  const sources = [
    `import { m } from ${JSON.stringify(join(dir, "m.ts"))} with { type: "macro" };\nexport default () => <div>{m()}</div>;`,
    `import { m } from "./m.ts" with { type: "macro" };\nexport default () => <div>{m()}</div>;`,
    `import { m } from ${JSON.stringify(join(dir, "m.ts"))} assert { type: "macro" };\nexport default () => <div>{m()}</div>;`,
    `import { useState } from "react" with { type: "macro" };\nexport default () => <div>{useState()}</div>;`,
    `import { useState } from "react" assert { type: "macro" };\nexport default () => <div>{useState()}</div>;`,
  ];
  for (const source of sources) {
    await writeFile(join(dir, "tile.tsx"), source);
    const result = await compileWidgetDir(dir, { root: rice });
    expect(result.js).toBeNull();
    expect(result.error).not.toBeNull();
    expect(await Bun.file(marker).exists()).toBe(false);
  }
});

test("JSX text that looks like an import attribute is not refused", async () => {
  const text = await compile(`export default () => <p>Prices "live" with {1} coins</p>;`);
  expect(text.error).toBeNull();
});

test("a syntax error is reported with its line, its column and the text of the line", async () => {
  const result = await compile(`export default function Tile() {\n  return <div>;\n}`);
  expect(result.js).toBeNull();
  expect(result.error).toMatch(/^tile\.tsx \(line 2, column \d+\): /);
  expect(result.error).toContain('(near "return <div>;")');
});

test("a long line shows only the part around the error", async () => {
  const result = await compile(`export default () => <div>${"x".repeat(3000)}</p>;`);
  expect(result.js).toBeNull();
  expect(result.error?.length).toBeLessThan(400);
});

test("an adversarial 256 KB source finishes fast and is refused or compiled, never hangs", async () => {
  const size = WIDGET_SOURCE_MAX_BYTES;
  const sources = [
    "export ".repeat(Math.ceil(size / 7)),
    "import ".repeat(Math.ceil(size / 7)),
    "import x from 'a' ".repeat(Math.ceil(size / 18)),
    "import {".repeat(Math.ceil(size / 8)),
  ];
  for (const source of sources) {
    const dir = await widget("adversarial", source.slice(0, size));
    const started = performance.now();
    const result = await compileWidgetDir(dir, { root: rice });
    expect(performance.now() - started).toBeLessThan(1000);
    expect(result.js).toBeNull();
    expect(result.error).not.toBeNull();
  }
});

test("a tile without a default export is refused", async () => {
  const result = await compile(`export const Tile = () => <div />;`);
  expect(result.js).toBeNull();
  expect(result.error).toContain('"export default"');
});

test("text that looks like a default export does not pass for one", async () => {
  for (const source of [
    `const s = "as default";\nexport const Tile = () => <div>{s}</div>;`,
    `export const Tile = () => <div>{"export default"}</div>;`,
    `// export default\nexport const Tile = () => <div>as default</div>;`,
  ]) {
    const result = await compile(source);
    expect(result.js).toBeNull();
    expect(result.error).toContain('"export default"');
  }
});

test("every form of default export passes", async () => {
  for (const source of [
    `export default function Tile() { return <div />; }`,
    `const Tile = () => <div />;\nexport { Tile as default };`,
    `export default class Tile { render() { return null; } }`,
    `const Tile = () => <div />;\nexport default Tile;`,
  ]) {
    expect((await compile(source)).error).toBeNull();
  }
});

test("a name the kit does not export is an error that hides the kit file name", async () => {
  const kit = await compile(`import { Nope } from "portyx";\nexport default () => <Nope />;`);
  expect(kit.js).toBeNull();
  expect(kit.error).toContain("portyx has no export Nope in portyx widgets");
  const react = await compile(`import { useFoo } from "react";\nexport default () => useFoo();`);
  expect(react.error).toContain("react has no export useFoo in portyx widgets");
  for (const error of [kit.error, react.error]) {
    expect(error).not.toContain(".mjs");
    expect(error).not.toContain("kit:");
  }
});

test("the compiler accepts exactly the shared React names, which the frame runtime provides", async () => {
  expect([...REACT_EXPORTS]).toEqual([...WIDGET_REACT_NAMES]);
  const names = [...WIDGET_REACT_NAMES].filter((n) => n !== "version");
  const result = await compile(
    `import { ${names.join(", ")} } from "react";\nexport default () => <div>{String([${names.join(", ")}].length)}</div>;`,
  );
  expect(result.error).toBeNull();
});

test("a preact/compat name that the runtime does not expose is a clear compile error", async () => {
  for (const name of ["use", "useEffectEvent", "lazy", "Suspense", "createPortal"]) {
    const result = await compile(
      `import { ${name} } from "react";\nexport default () => <div>{String(${name})}</div>;`,
    );
    expect(result.error).toContain(`react has no export ${name} in portyx widgets`);
  }
});

test("a React name that preact/compat lacks is a clear compile error", async () => {
  const lacking = [
    "useActionState",
    "useOptimistic",
    "Activity",
    "cache",
    "Profiler",
    "cacheSignal",
  ];
  for (const name of lacking) {
    expect(REACT_EXPORTS as readonly string[]).not.toContain(name);
    const result = await compile(
      `import { ${name} } from "react";\nexport default () => <div>{String(${name})}</div>;`,
    );
    expect(result.js).toBeNull();
    expect(result.error).toContain(`react has no export ${name} in portyx widgets`);
    expect(result.error).not.toContain(".mjs");
    expect(result.error).not.toContain("kit:");
  }
});

test("a missing tile or manifest is named", async () => {
  expect((await compileWidgetDir(await widget("a", null), { root: rice })).error).toBe(
    "tile.tsx is missing",
  );
  const noManifest = await compileWidgetDir(await widget("b", GOOD, null), { root: rice });
  expect(noManifest.error).toBe("widget.json is missing");
});

test("a bad manifest keeps the tile uncompiled and names the problem", async () => {
  const bad = await compileWidgetDir(await widget("c", GOOD, '{"title":"T","extra":1}'), {
    root: rice,
  });
  expect(bad.js).toBeNull();
  expect(bad.manifest).toBeNull();
  expect(bad.error).toContain('unknown key "extra"');
  const notJson = await compileWidgetDir(await widget("d", GOOD, "{nope"), { root: rice });
  expect(notJson.error).toBe("widget.json is not valid JSON (JSON Parse error: Expected '}')");
});

test("the size cap applies to the tile and to the manifest", async () => {
  const huge = `export default () => <div />;\n// ${"x".repeat(WIDGET_SOURCE_MAX_BYTES)}\n`;
  const tile = await compileWidgetDir(await widget("big-tile", huge), { root: rice });
  expect(tile.error).toBe(`tile.tsx is larger than ${WIDGET_SOURCE_MAX_BYTES} bytes`);
  const manifest = JSON.stringify({ title: "T", hosts: [] }).padEnd(
    WIDGET_SOURCE_MAX_BYTES + 1,
    " ",
  );
  const man = await compileWidgetDir(await widget("big-man", GOOD, manifest), { root: rice });
  expect(man.error).toBe(`widget.json is larger than ${WIDGET_SOURCE_MAX_BYTES} bytes`);
  // At the cap exactly, a file is accepted.
  const prefix = "export default () => <div />;\n//";
  const exact = prefix + "x".repeat(WIDGET_SOURCE_MAX_BYTES - prefix.length);
  expect(Buffer.byteLength(exact)).toBe(WIDGET_SOURCE_MAX_BYTES);
  const ok = await compileWidgetDir(await widget("exact", exact), { root: rice });
  expect(ok.error).toBeNull();
});

test("a tile that is a link to a file outside the rice folder is refused and never read", async () => {
  const secret = join(outside, "secret.tsx");
  await writeFile(secret, `export default () => <div>SECRET</div>;`);
  const dir = await widget("linked", null);
  await symlink(secret, join(dir, "tile.tsx"));
  const result = await compileWidgetDir(dir, { root: rice });
  expect(result.js).toBeNull();
  expect(result.error).toContain("tile.tsx is a link that leads outside the rice folder");
});

test("a manifest that is a link outside the rice folder is refused", async () => {
  const target = join(outside, "widget.json");
  await writeFile(target, '{"title":"Outside"}');
  const dir = await widget("linked-manifest", GOOD, null);
  await symlink(target, join(dir, "widget.json"));
  const result = await compileWidgetDir(dir, { root: rice });
  expect(result.error).toContain("widget.json is a link that leads outside the rice folder");
});

test("a widget folder that is a link outside the rice folder is refused", async () => {
  await writeFile(join(outside, "tile.tsx"), GOOD);
  await writeFile(join(outside, "widget.json"), '{"title":"T"}');
  const dir = join(rice, "widgets", "dirlink");
  await symlink(outside, dir);
  const result = await compileWidgetDir(dir, { root: rice });
  expect(result.js).toBeNull();
  expect(result.error).toContain("leads outside the rice folder");
});

test("a link that stays inside the rice folder is followed", async () => {
  const shared = join(rice, "shared.tsx");
  await writeFile(shared, GOOD);
  const dir = await widget("inner-link", null);
  await symlink(shared, join(dir, "tile.tsx"));
  const result = await compileWidgetDir(dir, { root: rice });
  expect(result.error).toBeNull();
});

test("the cache returns the module for an unchanged source without compiling again", async () => {
  const cache = new Map<string, CompileCacheEntry>();
  const dir = await widget("cached", GOOD);
  const first = await compileWidgetDir(dir, { root: rice, cache });
  expect(cache.size).toBe(1);
  cache.set(first.hash as string, { js: "CACHED" });
  const second = await compileWidgetDir(dir, { root: rice, cache });
  expect(second.js).toBe("CACHED");
  expect(second.hash).toBe(first.hash);
  await writeFile(join(dir, "tile.tsx"), `${GOOD}\n// changed`);
  const third = await compileWidgetDir(dir, { root: rice, cache });
  expect(third.hash).not.toBe(first.hash);
  expect(third.js).not.toBe("CACHED");
});

test("a compile error is cached too: the same bad source does not build again", async () => {
  const cache = new Map<string, CompileCacheEntry>();
  const dir = await widget("bad-cached", `export default () => <div>;`);
  const first = await compileWidgetDir(dir, { root: rice, cache });
  expect(first.js).toBeNull();
  expect(first.error).toContain("tile.tsx (line 1");
  expect(first.cacheKey).toMatch(/^[0-9a-f]{16}$/);
  expect(cache.size).toBe(1);
  // A changed entry shows the second call came from the cache.
  cache.set(first.cacheKey as string, { error: "FROM CACHE" });
  const second = await compileWidgetDir(dir, { root: rice, cache });
  expect(second.error).toBe("FROM CACHE");
  expect(second.manifest).toEqual({ title: "T" });
  expect(second.js).toBeNull();
});

test("the compiled output holds no rice folder path and no user name, for every Node and Bun path name", async () => {
  const source = `const probe = [
  __dirname, __filename, process.env.NODE_ENV,
  import.meta.url, import.meta.dir, import.meta.path, import.meta.file,
  import.meta.dirname, import.meta.filename, import.meta.env, import.meta.main,
  import.meta.resolve("x"), import.meta, typeof require, require.main,
];
export default function Tile() {
  return <p>{JSON.stringify(probe)}</p>;
}
`;
  const dir = await widget("leak", source);
  const result = await compileWidgetDir(dir, { root: rice });
  expect(result.error).toBeNull();
  const js = result.js as string;
  const names = new Set([userInfo().username, basename(homedir())]);
  for (const part of [root, rice, dir, ...[...names].filter((name) => name.length > 2)]) {
    expect(js).not.toContain(part);
  }
  expect(js).not.toContain("/tile.tsx");
  expect(js).not.toContain("portyx-widget-compiler-");
  expect(js).not.toContain('"development"');
});

test("an import with attributes is refused on any specifier, with the line", async () => {
  const head = 'import { Stat } from "portyx";\n';
  const body = 'export default function Tile() { return <Stat label="a" value="b" />; }\n';
  const cases: [string, string][] = [
    ["static with on portyx", `import { Stat } from "portyx" with { type: "json" };\n${body}`],
    ["static assert on react", `${head}import R from 'react' assert { type: "json" };\n${body}`],
    ["side effect import", `${head}import "react" with { type: "css" };\n${body}`],
    ["type macro", `${head}import { Muted } from "portyx" with { type: "macro" };\n${body}`],
    ["re-export", `${head}export * from "react" with { type: "json" };\n${body}`],
    ["named re-export", `${head}export { useState } from "react" with { type: "json" };\n${body}`],
    ["comment in the gap", `${head}import R from "react" /* x */ with { type: "json" };\n${body}`],
    ["next line", `${head}import R from "react"\nwith { type: "json" };\n${body}`],
    [
      "jsx text before it",
      `${head}const j = <p>Don't</p>;\nimport R from "react" with { type: "json" };\n${body}`,
    ],
  ];
  for (const [name, source] of cases) {
    const result = await compile(source);
    expect(result.js, name).toBeNull();
    // On its own line, `with {` is a `with` statement to Bun: a syntax error, still refused.
    expect(result.error, name).toMatch(/attributes|Expected/);
  }
  const located = await compile(`${head}\n\nimport R from "react" with { type: "json" };\n${body}`);
  expect(located.error).toContain("line 4");
});

test("every dynamic import() is refused, with the line", async () => {
  const head = 'import { Stat } from "portyx";\n';
  const body = 'export default function Tile() { return <Stat label="a" value="b" />; }\n';
  const cases: [string, string][] = [
    ["literal", `${head}const p = import("react");\n${body}`],
    ["variable", `${head}const m = "react";\nconst p = import(m);\n${body}`],
    ["options", `${head}const p = import(m, { with: { type: "json" } });\n${body}`],
    ["space", `${head}const p = import ("react");\n${body}`],
    ["comment before the bracket", `${head}const p = import/* x */("react");\n${body}`],
    ["after jsx text", `${head}const j = <p>Don't</p>; const p = import(m);\n${body}`],
    ["in a template", `${head}const p = \`${"${"}import(m)}\`;\n${body}`],
  ];
  for (const [name, source] of cases) {
    const result = await compile(source);
    expect(result.js, name).toBeNull();
    expect(result.error, name).toMatch(/dynamic import/);
  }
  const located = await compile(`${head}\n\nconst p = import(m);\n${body}`);
  expect(located.error).toContain("line 4");
});

test("a source with no import attributes is not refused for them", async () => {
  const result = await compile(`import { Stat } from "portyx";
// The word with { is fine in a comment about nothing else.
const text = "with { type: json }";
export default function Tile() {
  const wait = new Promise((resolve) => setTimeout(resolve, 1));
  return <Stat label={text.length > 0 ? "a" : "b"} value={String(wait)} />;
}
`);
  expect(result.error).toBeNull();
});

test("JSX text that holds from, with and a brace is not refused", async () => {
  const result = await compile(`import { Stat } from "portyx";
export default function Tile() {
  const n = 3;
  return <div><p>Shipped from "London" with {n} parcels</p><p>import "a" assert {n}</p><Stat label="a" value="b" /></div>;
}
`);
  expect(result.error).toBeNull();
});

test("findDynamicImport finds only a real import call", () => {
  expect(findDynamicImport('import("a")')).toBe(0);
  expect(findDynamicImport("x = import ( a )")).toBe(4);
  expect(findDynamicImport('x.import("a")')).toBe(-1);
  expect(findDynamicImport('reimport("a")')).toBe(-1);
  expect(findDynamicImport('import { a } from "b";')).toBe(-1);
  expect(findDynamicImport("")).toBe(-1);
});

test("the import checks are linear: a 256 KB adversarial source is judged in under 250 ms", async () => {
  const size = WIDGET_SOURCE_MAX_BYTES;
  const head = 'import { Stat } from "portyx";\n';
  const tail = 'export default () => <Stat label="a" value="b" />;\n';
  const unit = ['"from/*"', "import/*", "import(", "with/*", "with ", "import ", '"a" with {'];
  const sources = unit.map((u) => head + u.repeat(Math.ceil(size / u.length)));
  sources.push(
    `${head}/*${"with ".repeat(50_000)}*/${tail}`,
    `${head}${"import".padEnd(60, " ")}${" ".repeat(200_000)}${tail}`,
    `${head}const s = "${"import(".repeat(30_000)}";\n${tail}`,
    `${head}const s = <p>${'from "x" with {n} '.repeat(12_000)}</p>;\n${tail}`,
  );
  for (const full of sources) {
    const source = full.slice(0, size);
    scanSource(source); // the first call builds the scanner
    const started = performance.now();
    scanSource(source);
    // The old quadratic check took about 10 s here; 250 ms leaves room for slow CI runners.
    expect(performance.now() - started, source.slice(32, 60)).toBeLessThan(250);
  }
});
