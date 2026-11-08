import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerBuild } from "@daemon/build-info";
import { WIDGET_RUNTIME_ASSET } from "@shared";
import {
  cspHash,
  defaultRuntimeLoader,
  diskRuntimeLoader,
  embeddedRuntimeLoader,
  inlineScript,
} from "./widget-runtime";

let root: string;
const env = process.env.PORTYX_WEB_DIST;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "portyx-widget-runtime-"));
});

afterEach(async () => {
  registerBuild(null);
  if (env === undefined) delete process.env.PORTYX_WEB_DIST;
  else process.env.PORTYX_WEB_DIST = env;
  await rm(root, { recursive: true, force: true });
});

const version = (js: string) => createHash("sha256").update(js).digest("hex").slice(0, 16);

test("the disk loader reads the runtime from a web build folder and follows a rebuild", async () => {
  const load = diskRuntimeLoader(root);
  const missing = await load();
  expect("error" in missing && missing.error).toContain(WIDGET_RUNTIME_ASSET);
  const file = join(root, WIDGET_RUNTIME_ASSET);
  await writeFile(file, "var a=1;");
  const first = await load();
  expect("runtime" in first && first.runtime).toEqual({
    js: "var a=1;",
    version: version("var a=1;"),
  });
  await writeFile(file, "var a=22;");
  await utimes(file, new Date(), new Date(Date.now() + 5000));
  const second = await load();
  expect("runtime" in second && second.runtime.js).toBe("var a=22;");
});

test("the embedded loader reads the file of the embedded SPA, and says so when it is not there", async () => {
  const file = join(root, "embedded.js");
  await writeFile(file, "var e=1;");
  const ok = await embeddedRuntimeLoader({ [WIDGET_RUNTIME_ASSET]: file })();
  expect("runtime" in ok && ok.runtime.version).toBe(version("var e=1;"));
  const none = await embeddedRuntimeLoader({ "index.html": file })();
  expect("error" in none && none.error).toContain("missing from this build");
  // Own keys only.
  const proto = await embeddedRuntimeLoader({})();
  expect("error" in proto).toBe(true);
});

test("the default loader: PORTYX_WEB_DIST wins, then the embedded SPA", async () => {
  const dist = join(root, "dist");
  await Bun.write(join(dist, WIDGET_RUNTIME_ASSET), "var d=1;");
  const embedded = join(root, "embedded.js");
  await writeFile(embedded, "var e=1;");
  registerBuild({
    version: "1.0.0",
    commit: null,
    spa: { "index.html": embedded, [WIDGET_RUNTIME_ASSET]: embedded },
  });
  const load = defaultRuntimeLoader();
  process.env.PORTYX_WEB_DIST = dist;
  const fromDist = await load();
  expect("runtime" in fromDist && fromDist.runtime.js).toBe("var d=1;");
  delete process.env.PORTYX_WEB_DIST;
  const fromBinary = await load();
  expect("runtime" in fromBinary && fromBinary.runtime.js).toBe("var e=1;");
});

test("inlineScript breaks </script and <!-- and keeps the meaning inside strings", () => {
  const out = inlineScript('a="</script><!--";b="</SCRIPT >"');
  expect(out).not.toMatch(/<\/script/i);
  expect(out).not.toContain("<!--");
  // `<\/` and `<\!` are the same characters inside a JavaScript string.
  expect(out).toBe('a="<\\/script><\\!--";b="<\\/SCRIPT >"');
});

test("cspHash is the sha256 of the exact text in base64", () => {
  expect(cspHash("abc")).toBe("'sha256-ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0='");
});
