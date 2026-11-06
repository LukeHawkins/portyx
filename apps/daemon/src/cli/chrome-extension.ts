import { lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { riceDir } from "./doctor";
import { flagValue, resolvePort, UsageError } from "./options";

/**
 * `portyx chrome-extension`: write a tiny Manifest V3 extension that makes the
 * dashboard the new tab page in Chrome, Edge and Brave. It asks for no permission.
 */
export const EXTENSION_NAME = "portyx new tab";

/** The default folder: `chrome-new-tab` inside the rice folder. */
export function defaultExtensionDir(
  env: Record<string, string | undefined>,
  home: string = homedir(),
): string {
  return join(riceDir(env, home), "chrome-new-tab");
}

/** The three files of the extension, by file name. */
export function extensionFiles(port: number, version: string): Record<string, string> {
  const url = `http://localhost:${port}/`;
  const manifest = {
    manifest_version: 3,
    name: EXTENSION_NAME,
    version: /^\d+(\.\d+){0,3}$/.test(version) ? version : "1.0.0",
    description: `Opens the portyx dashboard (${url}) in every new tab.`,
    chrome_url_overrides: { newtab: "newtab.html" },
    permissions: [],
  };
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>portyx</title>
    <meta http-equiv="refresh" content="0; url=${url}" />
    <style>
      html,
      body {
        margin: 0;
        height: 100%;
        background: #0b0b0f;
      }
    </style>
    <script src="newtab.js"></script>
  </head>
  <body></body>
</html>
`;
  const js = `location.replace(${JSON.stringify(url)});\n`;
  return {
    "manifest.json": `${JSON.stringify(manifest, null, 2)}\n`,
    "newtab.html": html,
    "newtab.js": js,
  };
}

/**
 * Check the target folder and create it when missing. A symlink is never
 * followed. An existing folder must hold a portyx manifest, else refuse.
 */
async function prepareTarget(dir: string): Promise<void> {
  const info = await lstat(dir).catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return null;
    throw e;
  });
  if (!info) {
    await mkdir(dir, { recursive: true });
    return;
  }
  if (info.isSymbolicLink()) {
    throw new UsageError(`${dir} is a symbolic link. Choose a real folder with --out.`);
  }
  if (!info.isDirectory()) {
    throw new UsageError(`${dir} is not a folder. Choose another folder with --out.`);
  }
  const manifestPath = join(dir, "manifest.json");
  const manifestInfo = await lstat(manifestPath).catch(() => null);
  let isPortyx = false;
  if (manifestInfo?.isFile()) {
    try {
      const parsed = JSON.parse(await readFile(manifestPath, "utf8")) as { name?: unknown };
      isPortyx = parsed.name === EXTENSION_NAME;
    } catch {
      isPortyx = false;
    }
  }
  if (!isPortyx) {
    throw new UsageError(
      `${dir} exists and is not a portyx extension folder. Nothing was changed. Choose another folder with --out.`,
    );
  }
}

/** Write one file; never write through a symlink. */
async function writeSafe(dir: string, name: string, content: string): Promise<void> {
  const path = join(dir, name);
  const info = await lstat(path).catch(() => null);
  if (info && !info.isFile()) {
    throw new UsageError(`${path} is not a plain file. Nothing more was written.`);
  }
  await writeFile(path, content);
}

export interface ExtensionResult {
  dir: string;
  port: number;
}

/** Write the extension. Returns the folder and port used. */
export async function writeExtension(
  args: readonly string[],
  env: Record<string, string | undefined>,
  version: string,
  home: string = homedir(),
): Promise<ExtensionResult> {
  const port = resolvePort(args, env);
  const out = flagValue(args, "out");
  const dir = resolve(out ?? defaultExtensionDir(env, home));
  await prepareTarget(dir);
  for (const [name, content] of Object.entries(extensionFiles(port, version))) {
    await writeSafe(dir, name, content);
  }
  return { dir, port };
}

/** The next steps, as text to print. */
export function nextSteps(result: ExtensionResult): string {
  return `portyx new tab extension written for http://localhost:${result.port}/
Folder: ${result.dir}

Next steps:
  1. Open chrome://extensions (edge://extensions in Edge, brave://extensions in Brave).
  2. Turn on Developer mode.
  3. Click "Load unpacked".
  4. Choose the folder above.
  5. Open a new tab.

A browser may ask once whether to keep the new tab page. Choose keep.`;
}
