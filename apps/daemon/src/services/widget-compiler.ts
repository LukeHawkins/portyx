import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { dirname, join, sep } from "node:path";
import {
  WIDGET_ENTRY,
  WIDGET_KIT_GLOBAL,
  WIDGET_MANIFEST,
  WIDGET_SOURCE_MAX_BYTES,
  type WidgetManifest,
} from "@shared";
import { ManifestError, validateManifest } from "./widget-manifest";

/**
 * Compiles one widget folder (`tile.tsx` + `widget.json`) into a browser ES module.
 *
 * A widget may import only `react`, `react/jsx-runtime` and `portyx`. The compiler resolves them
 * to small virtual modules that read `window.__portyxKit` when the module loads, so the output
 * holds no copy of React and no bare import. Any other import is an error.
 *
 * The kit the dashboard must put on `window.__portyxKit`:
 *   - `React`: the React namespace (default export and the named exports in `REACT_EXPORTS`).
 *   - `jsxRuntime`: `{ jsx, jsxs, Fragment }`. A kit without this key is read flat instead.
 *   - `portyx`: the kit exports in `KIT_EXPORTS`. A kit without this key is read flat instead.
 */

/** React API a widget may import by name (and from the default export). A name React lacks is undefined. */
export const REACT_EXPORTS = [
  "Children",
  "Component",
  "Fragment",
  "Profiler",
  "PureComponent",
  "StrictMode",
  "Suspense",
  "cloneElement",
  "createContext",
  "createElement",
  "createRef",
  "forwardRef",
  "isValidElement",
  "lazy",
  "memo",
  "startTransition",
  "use",
  "useActionState",
  "useCallback",
  "useContext",
  "useDebugValue",
  "useDeferredValue",
  "useEffect",
  "useId",
  "useImperativeHandle",
  "useInsertionEffect",
  "useLayoutEffect",
  "useMemo",
  "useOptimistic",
  "useReducer",
  "useRef",
  "useState",
  "useSyncExternalStore",
  "useTransition",
  "version",
] as const;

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

/** Part of every content hash: a changed shim changes every module URL, so no old copy is reused. */
const SHIM_SALT = createHash("sha256").update(JSON.stringify(SHIMS)).digest("hex").slice(0, 8);

const IMPORT_RULE = "widgets can import only react and portyx";

/** The result of compiling one widget folder. `error` is null exactly when `js` is set. */
export interface CompiledWidget {
  /** The parsed manifest, or null when it is missing or invalid. */
  manifest: WidgetManifest | null;
  /** The compiled ES module, or null on an error. */
  js: string | null;
  /** Content hash of the source (and the shims), or null on an error. */
  hash: string | null;
  /** One plain sentence, or null. */
  error: string | null;
}

export interface CompileOptions {
  /**
   * The rice folder. A file whose real path is outside it is refused. Defaults to the folder
   * two levels above the widget folder (`<rice>/widgets/<id>`).
   */
  root?: string;
  /** Compiled modules by content hash. A hit skips the compile. */
  cache?: Map<string, string>;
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
      // One byte past the cap: the file may have grown since the stat.
      const buffer = Buffer.alloc(WIDGET_SOURCE_MAX_BYTES + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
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
  return `${IMPORT_RULE} (found ${JSON.stringify(path)})`;
}

/**
 * An import with attributes (`with { ... }` or `assert { ... }`), static or dynamic. Bun runs
 * `with { type: "macro" }` imports as code at bundle time, before any plugin sees the import, so
 * the attribute itself is refused. `macros: false` in the build is the second guard.
 */
const IMPORT_ATTRIBUTES =
  /\b(?:import\b[^'"`(]*?|export\b[^'"`]*?\bfrom\s*)['"][^'"\n]*['"]\s*(?:with|assert)\s*\{|\bimport\s*\([^)]*\{\s*(?:with|assert)\s*:/;

/** The first import in `source` that a widget may not use, as an error sentence; else null. */
function findForbiddenImport(source: string): string | null {
  if (IMPORT_ATTRIBUTES.test(source)) {
    return `${WIDGET_ENTRY}: ${IMPORT_RULE}, and an import cannot carry attributes such as with { type: "macro" }`;
  }
  const imports = new Bun.Transpiler({ loader: "tsx" }).scanImports(source);
  for (const entry of imports) {
    if (!ALLOWED_IMPORTS.includes(entry.path))
      return `${WIDGET_ENTRY}: ${describeImport(entry.path)}`;
  }
  return null;
}

/** Compile `source` (already read and checked for size) to a browser module. */
async function buildModule(
  entry: string,
  source: string,
): Promise<{ js: string } | { error: string }> {
  try {
    // Scan first: Bun drops an unused import, but the rule is about the file, not the output.
    const forbidden = findForbiddenImport(source);
    if (forbidden) return { error: forbidden };
  } catch {
    // A syntax error stops the scan. The build below reports it with its line.
  }

  let importError: string | null = null;
  try {
    const result = await Bun.build({
      entrypoints: [entry],
      target: "browser",
      format: "esm",
      minify: true,
      write: false,
      throw: false,
      // A widget must never run code in the daemon while it compiles. Bun's build options in
      // bun-types do not list `macros`, but the build honours it ("Macros are disabled").
      macros: false,
      // Fixed here, so a stray tsconfig.json near the rice folder cannot change the output.
      jsx: { runtime: "automatic", importSource: "react", development: false },
      plugins: [
        {
          name: "portyx-widget-kit",
          setup(build) {
            build.onResolve({ filter: /.*/ }, (args) => {
              // The tile itself is served from memory: Bun never opens the file (or a link).
              if (args.kind.startsWith("entry-point")) return { path: entry, namespace: "widget" };
              if (!ALLOWED_IMPORTS.includes(args.path)) {
                importError ??= `${WIDGET_ENTRY}: ${describeImport(args.path)}`;
              }
              // The `.mjs` ending matters: without it Bun treats the shim as CommonJS when a
              // widget uses a default import (`import React from "react"`) and drops its exports.
              return { path: `${args.path}.mjs`, namespace: "kit" };
            });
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
      const line = log?.position?.line;
      const where = line ? ` (line ${line})` : "";
      return { error: `${WIDGET_ENTRY}${where}: ${log ? log.message : "compile failed"}` };
    }
    const output = result.outputs[0];
    if (!output) return { error: `${WIDGET_ENTRY} produced no output` };
    const js = await output.text();
    if (!/\bas default\b|\bexport default\b/.test(js)) {
      return { error: `${WIDGET_ENTRY} must export a component with "export default"` };
    }
    return { js };
  } catch (err) {
    if (importError) return { error: importError };
    return { error: `${WIDGET_ENTRY} cannot be compiled: ${firstLine(err)}` };
  }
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
    } catch {
      throw new ManifestError(`${WIDGET_MANIFEST} is not valid JSON`);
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
  if (cached !== undefined) return { manifest, js: cached, hash, error: null };

  const built = await buildModule(entry, source);
  if ("error" in built) return fail(built.error, manifest);
  options.cache?.set(hash, built.js);
  return { manifest, js: built.js, hash, error: null };
}
