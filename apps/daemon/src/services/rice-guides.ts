import { constants } from "node:fs";
import { lstat, mkdir, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildInfo } from "@daemon/build-info";
import { WIDGET_KIT_DTS, WIDGET_TYPES_FILE, WIDGETS_DIR } from "@shared";
import { agentsMd, claudeMd, MARKER_MD, MARKER_TS, markerTs } from "./rice-guides-text";

/** The marker line is the first line, so a short read is enough to find it. */
const HEAD_BYTES = 256;

/** True when a path is a symlink. A missing path is not. */
async function isSymlink(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isSymbolicLink();
  } catch {
    return false;
  }
}

/**
 * A regular file's first bytes as text, null when the path is missing, and "" (no marker) when
 * it is a symlink or another non-file. Never follows a symlink.
 */
async function readHead(path: string): Promise<string | null> {
  let info: Awaited<ReturnType<typeof lstat>>;
  try {
    info = await lstat(path);
  } catch {
    return null;
  }
  if (!info.isFile()) return "";
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const buffer = Buffer.alloc(HEAD_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0);
    return buffer.subarray(0, bytesRead).toString("utf8");
  } finally {
    await handle.close();
  }
}

/**
 * Write `content` to `path` when the file is missing, or still starts with `marker`.
 * A file the user edited (no marker), a symlink and a non-file are left alone.
 */
async function writeGuide(path: string, marker: string, content: string): Promise<void> {
  const head = await readHead(path);
  if (head !== null && !head.startsWith(marker)) return;
  if (head !== null) {
    if ((await readFile(path, "utf8")) === content) return;
  }
  const tmp = `${path}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    await writeFile(tmp, content, { mode: 0o644, flag: "wx" });
    await rename(tmp, path);
  } catch (error) {
    await rm(tmp, { force: true });
    throw error;
  }
}

/** The port in `DAEMON_PORT` when it is a valid port; the CLI sets it for a daemon on another port. */
function portFromEnv(): number | undefined {
  const port = Number(process.env.DAEMON_PORT);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : undefined;
}

/**
 * Writes the generated guides into the rice folder: `AGENTS.md` (the guide an AI reads),
 * `CLAUDE.md` (imports it) and `widgets/portyx.d.ts` (the kit types). `port` is the port the daemon
 * runs on (default: `DAEMON_PORT`, else the guide names the default port). Each file starts with a
 * marker line. A file is written only when it is missing or still has its marker, so a user
 * edit stays. A symlink is never followed or replaced. Creates the folders when needed.
 */
export async function ensureRiceGuides(riceDir: string, port?: number): Promise<void> {
  const version = buildInfo().version;
  const daemonPort = port ?? portFromEnv();
  await mkdir(riceDir, { recursive: true, mode: 0o700 });
  await writeGuide(join(riceDir, "AGENTS.md"), MARKER_MD, agentsMd(version, daemonPort));
  await writeGuide(join(riceDir, "CLAUDE.md"), MARKER_MD, claudeMd(version));

  const widgetsDir = join(riceDir, WIDGETS_DIR);
  if (await isSymlink(widgetsDir)) return;
  await mkdir(widgetsDir, { recursive: true, mode: 0o700 });
  await writeGuide(
    join(widgetsDir, WIDGET_TYPES_FILE),
    MARKER_TS,
    `${markerTs(version)}\n${WIDGET_KIT_DTS}`,
  );
}
