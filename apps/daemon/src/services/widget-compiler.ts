import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { dirname, join, sep } from "node:path";
import {
  WIDGET_ENTRY,
  WIDGET_EXPORT_GLOBAL,
  WIDGET_KIT_GLOBAL,
  WIDGET_MANIFEST,
  WIDGET_REACT_NAMES,
  WIDGET_SOURCE_MAX_BYTES,
  type WidgetManifest,
} from "@shared";
import { ManifestError, validateManifest } from "./widget-manifest";

/**
 * Compiles one widget folder (`tile.tsx` + `widget.json`) into a classic script (an IIFE) that
 * assigns the tile's default export to `window.__portyxWidget`. The widget frame inlines it.
 *
 * A widget may import only `react`, `react/jsx-runtime` and `portyx`. The compiler resolves them
 * to small virtual modules that read `window.__portyxKit` when the script runs, so the output
 * holds no copy of React and no bare import. Any other import is an error.
 *
 * The kit the widget frame runtime must put on `window.__portyxKit` before the widget runs:
 *   - `React`: the React namespace (default export and the named exports in `REACT_EXPORTS`).
 *   - `jsxRuntime`: `{ jsx, jsxs, Fragment }`. A kit without this key is read flat instead.
 *   - `portyx`: the kit exports in `KIT_EXPORTS`. A kit without this key is read flat instead.
 */

/**
 * React API a widget may import by name (and from the default export): exactly the names
 * `preact/compat` provides (preact 11.2.0), because the frame runtime maps "react" to it. Any
 * other React name (`Activity`, `useActionState`, `useOptimistic`, `cache`, `Profiler` and so on)
 * is a compile error: "react has no export X in portyx widgets". Keep this list equal to the
 * runtime's preact version.
 */
export const REACT_EXPORTS: readonly string[] = WIDGET_REACT_NAMES;

/** The `react/jsx-runtime` exports. */
export const JSX_EXPORTS = ["jsx", "jsxs", "Fragment"] as const;

/** The `portyx` kit exports (types such as `WidgetProps` are erased and need no export). */
export const KIT_EXPORTS = [
  "Stat",
  "List",
  "Button",
  "Muted",
  "useFetchJson",
  "useInterval",
  "useNow",
] as const;

const KIT_READ =
  `const K=window.${WIDGET_KIT_GLOBAL};` +
  `if(!K)throw new Error("The Portyx widget kit is missing: open the widget in the Portyx dashboard");`;

const SHIMS: Record<string, string> = {
  react:
    `${KIT_READ}const R=K.React;export default R;` + `export const {${REACT_EXPORTS.join(",")}}=R;`,
  "react/jsx-runtime":
    `${KIT_READ}const J=K.jsxRuntime??K;` +
    `export const {${JSX_EXPORTS.join(",")}}=J;export const jsxDEV=J.jsxDEV??J.jsx;`,
  portyx: `${KIT_READ}const P=K.portyx??K;export const {${KIT_EXPORTS.join(",")}}=P;`,
};
// The development runtime reads the same kit. Bun asks for it when it builds in development mode.
SHIMS["react/jsx-dev-runtime"] = SHIMS["react/jsx-runtime"] as string;

/** The import names a widget may use. */
export const ALLOWED_IMPORTS: readonly string[] = Object.keys(SHIMS);

/** The virtual entry: it assigns the tile's default export to the frame global. */
const ENTRY_SOURCE = `import W from "portyx-widget-tile";window.${WIDGET_EXPORT_GLOBAL}=W;`;
const ENTRY_TILE_IMPORT = "portyx-widget-tile";
const ENTRY_PATH = "portyx-widget-entry";

/**
 * Compile-time values that replace the Node and Bun names which would otherwise hold the rice
 * folder path or the OS user name. A widget that reads one gets an empty string (or undefined).
 * `import.meta` itself is not valid in a classic script, so it becomes an empty object.
 */
export const BUILD_DEFINE: Record<string, string> = {
  __dirname: '""',
  __filename: '""',
  "process.env.NODE_ENV": '"production"',
  "import.meta.url": '""',
  "import.meta.dir": '""',
  "import.meta.dirname": '""',
  "import.meta.path": '""',
  "import.meta.file": '""',
  "import.meta.filename": '""',
  "import.meta.env": "{}",
  "import.meta.main": "false",
  "import.meta": "{}",
  "require.main": "undefined",
};

/** Part of every content hash: a changed shim or entry changes every frame URL, so no old copy is reused. */
const SHIM_SALT = createHash("sha256")
  .update(JSON.stringify(SHIMS))
  .update("\0iife\0")
  .update(ENTRY_SOURCE)
  .update("\0define\0")
  .update(JSON.stringify(BUILD_DEFINE))
  .update("\0attrs3\0")
  .digest("hex")
  .slice(0, 8);

const IMPORT_RULE = "widgets can import only react and portyx";

/** One cached compile: the script, or the error text. Both are kept, so a bad tile compiles once. */
export type CompileCacheEntry = { js: string } | { error: string };

/** The result of compiling one widget folder. `error` is null exactly when `js` is set. */
export interface CompiledWidget {
  /** The parsed manifest, or null when it is missing or invalid. */
  manifest: WidgetManifest | null;
  /** The compiled IIFE script, or null on an error. */
  js: string | null;
  /** Content hash of the source (and the shims), or null on an error. */
  hash: string | null;
  /** One plain sentence, or null. */
  error: string | null;
  /** The content hash that keys the compile cache, set for a success and for a compile error. */
  cacheKey: string | null;
}

export interface CompileOptions {
  /**
   * The rice folder. A file whose real path is outside it is refused. Defaults to the folder
   * two levels above the widget folder (`<rice>/widgets/<id>`).
   */
  root?: string;
  /** Compile results (module or error) by content hash. A hit skips the compile. */
  cache?: Map<string, CompileCacheEntry>;
}

type FileRead = { bytes: Uint8Array } | { error: string };

/** Read one widget file. Refuses a link that leads outside `root`, a non-file and a file over the cap. */
async function readWidgetFile(root: string, path: string, name: string): Promise<FileRead> {
  let real: string;
  try {
    real = await realpath(path);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return { error: `${name} is missing` };
    return { error: `${name} could not be read` };
  }
  if (real !== root && !real.startsWith(root.endsWith(sep) ? root : root + sep)) {
    return { error: `${name} is a link that leads outside the rice folder, so it is not read` };
  }
  try {
    // O_NONBLOCK: a FIFO must not wait for a writer. O_NOFOLLOW: the real path is not a link.
    const handle = await open(
      real,
      constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW,
    );
    try {
      const info = await handle.stat();
      if (!info.isFile()) return { error: `${name} is not a regular file` };
      if (info.size > WIDGET_SOURCE_MAX_BYTES) {
        return { error: `${name} is larger than ${WIDGET_SOURCE_MAX_BYTES} bytes` };
      }
      // One byte past the stat size: a file that grew since the stat shows as too long. The
      // buffer is not zero-filled (a reload reads every widget file), and only the bytes read
      // are used.
      let buffer = Buffer.allocUnsafe(info.size + 1);
      let { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      if (bytesRead > info.size) {
        // The file grew: read again with room for the cap and one byte more.
        buffer = Buffer.allocUnsafe(WIDGET_SOURCE_MAX_BYTES + 1);
        ({ bytesRead } = await handle.read(buffer, 0, buffer.length, 0));
      }
      if (bytesRead > WIDGET_SOURCE_MAX_BYTES) {
        return { error: `${name} is larger than ${WIDGET_SOURCE_MAX_BYTES} bytes` };
      }
      return { bytes: buffer.subarray(0, bytesRead) };
    } finally {
      await handle.close();
    }
  } catch {
    return { error: `${name} could not be read` };
  }
}

function describeImport(path: string): string {
  return `${WIDGET_ENTRY}: ${IMPORT_RULE} (found ${JSON.stringify(path)})`;
}

const ATTRIBUTE_ERROR = `${WIDGET_ENTRY}: ${IMPORT_RULE}, and an import cannot carry attributes such as with { type: "macro" }`;

function lineOf(source: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < source.length; i++) if (source.charCodeAt(i) === 10) line++;
  return line;
}

const attributeError = (line: number | null): string =>
  `${WIDGET_ENTRY}${line ? ` (line ${line})` : ""}: ${IMPORT_RULE}, and an import cannot carry attributes such as with { type: "json" }`;

const dynamicImportError = (line: number | null): string =>
  `${WIDGET_ENTRY}${line ? ` (line ${line})` : ""}: ${IMPORT_RULE}, and a widget cannot use a dynamic import()`;

const isWordChar = (code: number): boolean =>
  (code >= 48 && code <= 57) ||
  (code >= 65 && code <= 90) ||
  (code >= 97 && code <= 122) ||
  code === 36 ||
  code === 95;

/** The index of the first non-space character at or after `from`, or -1. Linear. */
function skipSpace(text: string, from: number): number {
  let i = from;
  while (i < text.length && /\s/.test(text[i] as string)) i++;
  return i < text.length ? i : -1;
}

/**
 * Where a dynamic `import(` starts in plain JavaScript (the transpiled text: comments and JSX are
 * gone), or -1. A match inside a string is a false positive, which is the safe direction. One
 * pass over the text, so the cost is linear.
 */
export function findDynamicImport(code: string): number {
  let at = code.indexOf("import");
  while (at >= 0) {
    const before = at === 0 ? 0 : code.charCodeAt(at - 1);
    const member = at > 0 && code[at - 1] === ".";
    if (!member && !(at > 0 && isWordChar(before))) {
      const next = skipSpace(code, at + 6);
      if (next >= 0 && code[next] === "(") return at;
    }
    at = code.indexOf("import", at + 6);
  }
  return -1;
}

/** Every `with` or `assert` word of the source (a candidate import attribute), in order. */
const ATTRIBUTE_WORD = /(?<![\w$])(?:with|assert)(?![\w$])/g;

/**
 * True when the source has a static import or re-export with attributes (`with {` or `assert {`).
 * Bun drops the attributes when it transpiles, so the text cannot be read back from the output.
 * The test is made with the parser instead: every `with` and `assert` word is spelled differently
 * (same length), and the source is parsed again. An attribute then is a syntax error, while the
 * same words in JSX text, a string, a comment or a property name still parse. The cost is one
 * more parse of the source, linear, and only for a source that has such a word. Returns the 1-based
 * line of the attribute when it can be named, 0 when it cannot, and -1 for no attribute.
 */
function staticAttributes(source: string, transpiler: Bun.Transpiler): number {
  const words = [...source.matchAll(ATTRIBUTE_WORD)];
  if (words.length === 0) return -1;
  let changed = "";
  let last = 0;
  for (const word of words) {
    const at = word.index as number;
    changed += source.slice(last, at) + (word[0] === "with" ? "wiXh" : "asXert");
    last = at + word[0].length;
  }
  changed += source.slice(last);
  try {
    transpiler.transformSync(changed);
    return -1;
  } catch {
    // The parse fails now (and it did not before), so a word was a real attribute. Name the first
    // word that follows a string, a quote being the end of the specifier.
    for (const word of words) {
      const at = word.index as number;
      let j = at - 1;
      while (j >= 0 && /\s/.test(source[j] as string)) j--;
      const ch = source[j];
      if (ch === '"' || ch === "'" || (ch === "/" && source[j - 1] === "*")) {
        return lineOf(source, at);
      }
    }
    return 0;
  }
}

/** What one scan of the tile source finds. */
type SourceScan = { error: string } | { exports: readonly string[] } | null;

/** One scanner for every compile. `macro: false` is not in bun-types, but Bun honours it. */
let scanner: Bun.Transpiler | null = null;

/**
 * Scan the tile source for its imports and exports. The scan is linear in the source size. It must
 * be built with `macro: false`: without it, `scan` runs a `with { type: "macro" }` import as code
 * in the daemon, and a widget would run code on the user's machine. With it, such an import
 * throws "Macros are disabled", and the error below refuses it. Returns null when the scan
 * cannot parse the source: the build then reports the syntax error with its line.
 */
export function scanSource(source: string): SourceScan {
  // bun-types types `macro` as a map, so the cast goes through unknown.
  scanner ??= new Bun.Transpiler({
    loader: "tsx",
    macro: false,
  } as unknown as Bun.TranspilerOptions);
  let found: { imports: { path: string }[]; exports: string[] };
  try {
    found = scanner.scan(source);
  } catch (err) {
    if (/macros are disabled/i.test(firstLine(err))) return { error: ATTRIBUTE_ERROR };
    return null;
  }
  for (const entry of found.imports) {
    if (!ALLOWED_IMPORTS.includes(entry.path)) return { error: describeImport(entry.path) };
  }
  // The transpiled text has no comments and no JSX, and it keeps every dynamic `import(`. A
  // widget has no use for one (it can import only react and portyx, which are static), so any
  // one is refused. A source that does not transpile is left to the build, which names the error.
  let code: string;
  try {
    code = scanner.transformSync(source);
  } catch {
    return null;
  }
  if (findDynamicImport(code) >= 0) {
    let line: number | null = null;
    for (
      let at = source.indexOf("import");
      at >= 0 && line === null;
      at = source.indexOf("import", at + 6)
    ) {
      const next = skipSpace(source, at + 6);
      if (next >= 0 && source[next] === "(") line = lineOf(source, at);
    }
    return { error: dynamicImportError(line) };
  }
  const attributes = staticAttributes(source, scanner);
  if (attributes >= 0) return { error: attributeError(attributes || null) };
  return { exports: found.exports };
}

/** Compile `source` (already read and checked for size) to a classic script (an IIFE). */
async function buildModule(
  entry: string,
  source: string,
): Promise<{ js: string } | { error: string }> {
  // Scan first: Bun drops an unused import, but the rule is about the file, not the output.
  const scan = scanSource(source);
  if (scan && "error" in scan) return { error: scan.error };

  let importError: string | null = null;
  try {
    const result = await Bun.build({
      entrypoints: [entry],
      target: "browser",
      format: "iife",
      minify: true,
      write: false,
      throw: false,
      // A widget must never run code in the daemon while it compiles. Bun's build options in
      // bun-types do not list `macros`, but the build honours it ("Macros are disabled").
      macros: false,
      // Nothing of the build machine may reach the output: no folder path, no user name.
      define: BUILD_DEFINE,
      // Fixed here, so a stray tsconfig.json near the rice folder cannot change the output.
      jsx: { runtime: "automatic", importSource: "react", development: false },
      plugins: [
        {
          name: "portyx-widget-kit",
          setup(build) {
            build.onResolve({ filter: /.*/ }, (args) => {
              // The entry is virtual: it imports the tile and assigns it to the frame global.
              // The tile is served from memory: Bun never opens the file (or a link).
              if (args.kind.startsWith("entry-point")) {
                return { path: ENTRY_PATH, namespace: "portyx-entry" };
              }
              if (args.path === ENTRY_TILE_IMPORT && args.importer === ENTRY_PATH) {
                return { path: entry, namespace: "widget" };
              }
              if (!ALLOWED_IMPORTS.includes(args.path)) {
                importError ??= describeImport(args.path);
              }
              // The `.mjs` ending matters: without it Bun treats the shim as CommonJS when a
              // widget uses a default import (`import React from "react"`) and drops its exports.
              return { path: `${args.path}.mjs`, namespace: "kit" };
            });
            build.onLoad({ filter: /.*/, namespace: "portyx-entry" }, () => ({
              contents: ENTRY_SOURCE,
              loader: "js",
            }));
            build.onLoad({ filter: /.*/, namespace: "widget" }, () => ({
              contents: source,
              loader: "tsx",
            }));
            build.onLoad({ filter: /.*/, namespace: "kit" }, (args) => ({
              contents: SHIMS[args.path.replace(/\.mjs$/, "")] ?? "export {}",
              loader: "js",
            }));
          },
        },
      ],
    } as Bun.BuildConfig & { macros: boolean });
    if (importError) return { error: importError };
    if (!result.success) {
      const log = result.logs.find((entry) => entry.level === "error") ?? result.logs[0];
      // The entry imports the tile's default export, so a tile without one fails in the build.
      if (log && NO_DEFAULT.test(log.message)) return { error: NO_DEFAULT_ERROR };
      return { error: describeBuildError(log) };
    }
    const output = result.outputs[0];
    if (!output) return { error: `${WIDGET_ENTRY} produced no output` };
    const js = await output.text();
    // The scan lists the real exports, so a string such as "as default" cannot pass for one. The
    // scan can fail on a source that builds; the minified output then has no export to check.
    if (!scan?.exports.includes("default")) return { error: NO_DEFAULT_ERROR };
    return { js };
  } catch (err) {
    if (importError) return { error: importError };
    return { error: `${WIDGET_ENTRY} cannot be compiled: ${firstLine(err)}` };
  }
}

const NO_DEFAULT_ERROR = `${WIDGET_ENTRY} must export a component with "export default"`;

/** The build error for a tile with no default export (the virtual entry imports it). */
const NO_DEFAULT = /^No matching export in "widget:[^"]*" for import "default"/;

/** The longest part of a source line that an error shows. */
const LINE_TEXT_MAX = 100;

/** A name the kit does not export: Bun words it with the hidden kit file name, so it is reworded. */
const MISSING_EXPORT = /^No matching export in "kit:([^"]+?)(?:\.mjs)?" for import "([^"]+)"/;

/**
 * One plain sentence for a build error: the line and column, the Bun message, and the text of
 * the line. A missing kit name does not show the hidden kit file.
 */
function describeBuildError(log: Bun.BuildOutput["logs"][number] | undefined): string {
  if (!log) return `${WIDGET_ENTRY}: compile failed`;
  const position = log.position;
  const where = position?.line
    ? ` (line ${position.line}${position.column ? `, column ${position.column}` : ""})`
    : "";
  const missing = MISSING_EXPORT.exec(log.message);
  const message = missing
    ? `${missing[1]} has no export ${missing[2]} in portyx widgets`
    : log.message;
  const line = position?.lineText ?? "";
  // A long (minified) line shows the part around the column.
  const from = line.length > LINE_TEXT_MAX ? Math.max(0, (position?.column ?? 1) - 41) : 0;
  const text = line.slice(from, from + LINE_TEXT_MAX).trim();
  const near = text ? ` (near ${JSON.stringify(text)})` : "";
  return `${WIDGET_ENTRY}${where}: ${message}${near}`;
}

function firstLine(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  return text.split("\n")[0]?.trim() || "unknown error";
}

/** Content hash of a tile source: 16 hex characters. */
export function hashSource(source: string): string {
  return createHash("sha256")
    .update(SHIM_SALT)
    .update("\0")
    .update(source)
    .digest("hex")
    .slice(0, 16);
}

/**
 * Read, validate and compile one widget folder. Never throws on a bad widget: the reason is in
 * `error`. The manifest is checked first, then the tile. A file link that leads outside the rice
 * folder is refused; the sizes of both files are capped at `WIDGET_SOURCE_MAX_BYTES`.
 */
export async function compileWidgetDir(
  dir: string,
  options: CompileOptions = {},
): Promise<CompiledWidget> {
  const fail = (error: string, manifest: WidgetManifest | null = null): CompiledWidget => ({
    manifest,
    js: null,
    hash: null,
    error,
    cacheKey: null,
  });

  let root: string;
  try {
    root = await realpath(options.root ?? dirname(dirname(dir)));
  } catch {
    return fail("the rice folder could not be read");
  }

  const manifestFile = await readWidgetFile(root, join(dir, WIDGET_MANIFEST), WIDGET_MANIFEST);
  if ("error" in manifestFile) return fail(manifestFile.error);
  let manifest: WidgetManifest;
  try {
    let raw: unknown;
    try {
      raw = JSON.parse(new TextDecoder().decode(manifestFile.bytes));
    } catch (err) {
      throw new ManifestError(`${WIDGET_MANIFEST} is not valid JSON (${firstLine(err)})`);
    }
    manifest = validateManifest(raw);
  } catch (err) {
    if (err instanceof ManifestError) return fail(err.message);
    throw err;
  }

  const entry = join(dir, WIDGET_ENTRY);
  const tile = await readWidgetFile(root, entry, WIDGET_ENTRY);
  if ("error" in tile) return fail(tile.error, manifest);
  const source = new TextDecoder().decode(tile.bytes);

  const hash = hashSource(source);
  const cached = options.cache?.get(hash);
  if (cached !== undefined) {
    if ("error" in cached) return { ...fail(cached.error, manifest), cacheKey: hash };
    return { manifest, js: cached.js, hash, error: null, cacheKey: hash };
  }

  const built = await buildModule(entry, source);
  if ("error" in built) {
    options.cache?.set(hash, { error: built.error });
    return { ...fail(built.error, manifest), cacheKey: hash };
  }
  options.cache?.set(hash, { js: built.js });
  return { manifest, js: built.js, hash, error: null, cacheKey: hash };
}
