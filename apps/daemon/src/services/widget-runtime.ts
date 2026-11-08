import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { type EmbeddedSpa, embeddedSpa } from "@daemon/build-info";
import { WIDGET_RUNTIME_ASSET } from "@shared";

/** A runtime file larger than this is refused (the real one is a few hundred KB). */
export const WIDGET_RUNTIME_MAX_BYTES = 8 * 1024 * 1024;

/** The widget frame runtime: the script text and its content hash (the `v` of its URL). */
export interface WidgetRuntime {
  js: string;
  /** 16 hex characters of the sha256 of `js`. */
  version: string;
}

/** The runtime, or a plain sentence that says why it is not available. */
export type RuntimeResult = { runtime: WidgetRuntime } | { error: string };

/** Reads the runtime. A loader may cache; it must never throw. */
export type RuntimeLoader = () => Promise<RuntimeResult>;

/**
 * Make script text safe between `<script>` and `</script>`. `</script` and `<!--` would end or
 * alter the element. `<\/` and `<\!` mean the same inside a JavaScript string, a template or a
 * regular expression. Code that uses them as operators fails with an error in the frame.
 */
export function inlineScript(js: string): string {
  return js.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
}

/** The CSP hash source of inline text, over the exact bytes between the tags. */
export function cspHash(text: string): string {
  return `'sha256-${createHash("sha256").update(text).digest("base64")}'`;
}

function prepare(js: string): WidgetRuntime {
  return { js, version: createHash("sha256").update(js).digest("hex").slice(0, 16) };
}

const MISSING = (where: string) =>
  `the widget runtime (${WIDGET_RUNTIME_ASSET}) is missing from ${where}: build the web app again`;

/**
 * A loader for the runtime inside the compiled binary. The embedded files never change, so it
 * reads once.
 */
export function embeddedRuntimeLoader(spa: EmbeddedSpa): RuntimeLoader {
  let cached: Promise<RuntimeResult> | null = null;
  return () => {
    cached ??= (async (): Promise<RuntimeResult> => {
      const path = Object.hasOwn(spa, WIDGET_RUNTIME_ASSET) ? spa[WIDGET_RUNTIME_ASSET] : undefined;
      if (path === undefined) return { error: MISSING("this build") };
      try {
        const file = Bun.file(path);
        if (file.size > WIDGET_RUNTIME_MAX_BYTES) {
          return { error: "the widget runtime is larger than the limit" };
        }
        return { runtime: prepare(await file.text()) };
      } catch {
        return { error: "the widget runtime could not be read" };
      }
    })();
    return cached;
  };
}

/**
 * A loader for the runtime in a web build folder (`PORTYX_WEB_DIST` or `apps/web/dist`). The file
 * is read again when its size or modification time changes, so a web rebuild needs no restart.
 */
export function diskRuntimeLoader(dist: string): RuntimeLoader {
  const path = join(dist, WIDGET_RUNTIME_ASSET);
  let cached: { key: string; runtime: WidgetRuntime } | null = null;
  return async () => {
    try {
      const info = await stat(path);
      if (!info.isFile()) return { error: MISSING(dist) };
      if (info.size > WIDGET_RUNTIME_MAX_BYTES) {
        return { error: "the widget runtime is larger than the limit" };
      }
      const key = `${info.size}:${info.mtimeMs}`;
      if (cached?.key !== key) cached = { key, runtime: prepare(await Bun.file(path).text()) };
      return { runtime: cached.runtime };
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") return { error: MISSING(dist) };
      return { error: "the widget runtime could not be read" };
    }
  };
}

/**
 * The loader the running daemon uses. Same order as the SPA: `PORTYX_WEB_DIST` wins, then the
 * files embedded in the binary, then `apps/web/dist` next to the daemon source. The choice is
 * made on each call, so a test (or a restart) that changes the environment is honoured.
 */
export function defaultRuntimeLoader(): RuntimeLoader {
  let embedded: { spa: EmbeddedSpa; load: RuntimeLoader } | null = null;
  const disk = new Map<string, RuntimeLoader>();
  return () => {
    const env = process.env.PORTYX_WEB_DIST;
    const spa = env ? null : embeddedSpa();
    if (spa) {
      if (embedded?.spa !== spa) embedded = { spa, load: embeddedRuntimeLoader(spa) };
      return embedded.load();
    }
    const dist = env || join(import.meta.dir, "../../../web/dist");
    let load = disk.get(dist);
    if (!load) {
      load = diskRuntimeLoader(dist);
      disk.set(dist, load);
    }
    return load();
  };
}
