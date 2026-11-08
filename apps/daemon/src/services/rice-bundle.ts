import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, realpath, rename, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join, sep } from "node:path";
import {
  RICE_EXPORT_MAX_BYTES,
  type RiceBundle,
  type RiceFile,
  THEME_FILE,
  THEME_MAX_BYTES,
  WIDGET_ENTRY,
  WIDGET_ID_PATTERN,
  WIDGET_MANIFEST,
  WIDGET_SOURCE_MAX_BYTES,
  WIDGETS_DIR,
  WIDGETS_MAX,
} from "@shared";

/**
 * The rice folder in an export, a backup, an import and a restore (see CONFIG-BACKUP.md).
 *
 * The bundle holds `theme.css` and, for every widget folder with a valid id, `tile.tsx` and
 * `widget.json`. It never holds the generated guides (`AGENTS.md`, `CLAUDE.md`,
 * `widgets/portyx.d.ts`) or any other file. Reading is safe (regular files only, no link that
 * leads outside the rice folder, the per-file caps). Writing is safe (temp file and rename, never
 * through a link). A bundle from outside is untrusted: the route layer validates it before this
 * file writes anything.
 */

/**
 * Largest config document accepted as an import body or read as a backup file. A real config is a
 * few KB. The rest is room for a full rice bundle (RICE_EXPORT_MAX_BYTES of text) after JSON
 * escaping, which can make a control character 6 bytes long.
 */
export const CONFIG_DOCUMENT_MAX_BYTES = 16 * 1024 * 1024;

/** The most files one bundle can hold: the theme, and a tile and a manifest for each widget. */
export const RICE_FILES_MAX = 1 + 2 * WIDGETS_MAX;

const WIDGET_FILES = [WIDGET_ENTRY, WIDGET_MANIFEST] as const;

/** The most bytes one file of this relative path may hold, or null when the path is not allowed. */
export function riceFileLimit(path: string): number | null {
  const parsed = parseRicePath(path);
  if (parsed === null) return null;
  return parsed.widget === null ? THEME_MAX_BYTES : WIDGET_SOURCE_MAX_BYTES;
}

/**
 * Split an allowed rice path. The only forms are `theme.css`, `widgets/<id>/tile.tsx` and
 * `widgets/<id>/widget.json`, where `<id>` matches WIDGET_ID_PATTERN. Anything else is null.
 */
export function parseRicePath(path: string): { widget: string | null } | null {
  if (path === THEME_FILE) return { widget: null };
  const parts = path.split("/");
  if (parts.length !== 3 || parts[0] !== WIDGETS_DIR) return null;
  const [, id, file] = parts as [string, string, string];
  if (!WIDGET_ID_PATTERN.test(id)) return null;
  if (!(WIDGET_FILES as readonly string[]).includes(file)) return null;
  return { widget: id };
}

/** The distinct widget ids in a bundle, in the order they first appear. */
export function bundleWidgetIds(bundle: RiceBundle | undefined | null): string[] {
  const ids: string[] = [];
  for (const file of bundle?.files ?? []) {
    const widget = parseRicePath(file.path)?.widget;
    if (widget && !ids.includes(widget)) ids.push(widget);
  }
  return ids;
}

/** A short fingerprint of a bundle, so two backups can be compared without keeping the text. */
export function riceDigest(bundle: RiceBundle | undefined | null): string {
  const files = bundle?.files ?? [];
  if (files.length === 0) return "";
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : 1));
  return createHash("sha256").update(JSON.stringify(sorted)).digest("hex");
}

// ---------------------------------------------------------------------------------------------
// Reading (export and backup)

type Candidate = { file: RiceFile; bytes: number; mtimeMs: number };

/** Read one rice file safely. Null when it is missing, not a regular file, a bad link, too big or not UTF-8. */
async function readRiceFile(
  root: string,
  relative: string,
  limit: number,
): Promise<Candidate | null> {
  try {
    const real = await realpath(join(root, relative));
    if (!real.startsWith(root.endsWith(sep) ? root : root + sep)) return null;
    // O_NONBLOCK: a FIFO must not wait for a writer. O_NOFOLLOW: the real path is not a link.
    const handle = await open(
      real,
      constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW,
    );
    try {
      const info = await handle.stat();
      if (!info.isFile() || info.size > limit) return null;
      // One byte past the cap: the file may have grown since the stat.
      const buffer = Buffer.alloc(limit + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      if (bytesRead > limit) return null;
      // ignoreBOM keeps a leading BOM, so the text writes back as the same bytes.
      const content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
        buffer.subarray(0, bytesRead),
      );
      return {
        file: { path: relative, content },
        bytes: bytesRead,
        mtimeMs: info.mtimeMs,
      };
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}

/** The widget folder names that are valid ids, sorted, at most WIDGETS_MAX (like the widget scan). */
async function widgetIds(root: string): Promise<string[]> {
  try {
    const widgetsDir = join(root, WIDGETS_DIR);
    // A widgets folder that is a link to somewhere else is not read.
    if ((await realpath(widgetsDir)) !== join(root, WIDGETS_DIR)) return [];
    const entries = await readdir(widgetsDir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
      .map((entry) => entry.name)
      .filter((name) => WIDGET_ID_PATTERN.test(name))
      .sort()
      .slice(0, WIDGETS_MAX);
  } catch {
    return [];
  }
}

/**
 * The rice bundle of a folder. A missing folder or a missing file is simply absent. A file that is
 * too big, not a regular file, not UTF-8 or a link that leaves the folder is skipped and the rest
 * still goes in. Never rejects.
 *
 * Budget: the whole bundle stays within `maxBytes` (UTF-8 bytes of the file text, default
 * RICE_EXPORT_MAX_BYTES). Units are the theme and each widget (its tile and manifest together).
 * They are considered newest first (latest file modification time), and a unit that does not fit
 * is skipped, so the oldest units drop first. The result is sorted by path, so the same files
 * always give the same bundle.
 */
export async function collectRiceBundle(
  riceDir: string,
  maxBytes: number = RICE_EXPORT_MAX_BYTES,
): Promise<RiceBundle> {
  let root: string;
  try {
    root = await realpath(riceDir);
  } catch {
    return { files: [] };
  }

  const units: Candidate[][] = [];
  const theme = await readRiceFile(root, THEME_FILE, THEME_MAX_BYTES);
  if (theme) units.push([theme]);
  for (const id of await widgetIds(root)) {
    const found: Candidate[] = [];
    for (const name of WIDGET_FILES) {
      const read = await readRiceFile(
        root,
        `${WIDGETS_DIR}/${id}/${name}`,
        WIDGET_SOURCE_MAX_BYTES,
      );
      if (read) found.push(read);
    }
    if (found.length > 0) units.push(found);
  }

  const newest = (unit: Candidate[]) => Math.max(...unit.map((c) => c.mtimeMs));
  units.sort(
    (a, b) => newest(b) - newest(a) || (a[0]?.file.path ?? "").localeCompare(b[0]?.file.path ?? ""),
  );

  const files: RiceFile[] = [];
  let used = 0;
  for (const unit of units) {
    const size = unit.reduce((sum, c) => sum + c.bytes, 0);
    if (used + size > maxBytes) continue;
    used += size;
    for (const c of unit) files.push(c.file);
  }
  files.sort((a, b) => (a.path < b.path ? -1 : 1));
  return { files };
}

// ---------------------------------------------------------------------------------------------
// Writing (import and restore)

/** The parts of `relative` below the rice folder, as cumulative paths: `widgets`, `widgets/id`, the file. */
function chain(relative: string): string[] {
  const parts = relative.split("/");
  return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
}

/**
 * Look at every path the bundle would write, and name each one that this Mac cannot take: a link
 * (a file or a folder inside the rice folder), or something that is not a regular file or a folder.
 * Nothing is changed. The route calls it before it replaces the config, so a refusal writes
 * nothing. Returns issue sentences; empty means every path is free to write. The rice folder
 * itself may be a link (dotfile managers do that): it is resolved first.
 */
export async function riceWriteIssues(riceDir: string, bundle: RiceBundle): Promise<string[]> {
  const issues: string[] = [];
  let root: string;
  try {
    root = await realpath(riceDir);
  } catch {
    // The rice folder does not exist yet: it is created, so nothing there can be a link.
    return issues;
  }
  const seen = new Set<string>();
  for (const file of bundle.files) {
    const parts = chain(file.path);
    for (const [index, part] of parts.entries()) {
      if (seen.has(part)) continue;
      seen.add(part);
      const last = index === parts.length - 1;
      try {
        const info = await lstat(join(root, part));
        if (info.isSymbolicLink()) {
          issues.push(`${part} is a link on this Mac, so it is not written through`);
        } else if (last ? !info.isFile() : !info.isDirectory()) {
          issues.push(
            `${part} exists on this Mac and is not a ${last ? "regular file" : "folder"}`,
          );
        }
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        // A missing path is created. A path below a file is not.
        if (code === "ENOTDIR") issues.push(`${part} cannot be created on this Mac`);
        else if (code !== "ENOENT") issues.push(`${part} cannot be checked on this Mac`);
      }
    }
  }
  return issues;
}

/** Make a folder inside the rice folder, or confirm it is a real folder (not a link). */
async function ensureRealDir(path: string): Promise<void> {
  try {
    const info = await lstat(path);
    if (!info.isDirectory()) throw new Error("rice path is not a folder");
    return;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  await mkdir(path);
  // Check again: a link could have taken the place between the two calls.
  if (!(await lstat(path)).isDirectory()) throw new Error("rice path is not a folder");
}

/**
 * Write a validated bundle into the rice folder. Creates folders, writes each file to a temp name
 * and renames it onto its path, and replaces a file at the same path. Other files are left alone.
 * Throws, before the file in question is written, when a folder on the way is a link. A link at the
 * file path itself is also refused (never replaced). The caller has validated the bundle.
 */
export async function writeRiceBundle(riceDir: string, bundle: RiceBundle): Promise<void> {
  await mkdir(riceDir, { recursive: true });
  const root = await realpath(riceDir);
  for (const file of bundle.files) {
    const parts = chain(file.path);
    for (const part of parts.slice(0, -1)) await ensureRealDir(join(root, part));
    const target = join(root, file.path);
    try {
      const info = await lstat(target);
      if (!info.isFile()) throw new Error("rice path is not a regular file");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    const tmp = join(dirname(target), `.${basename(target)}.${randomUUID()}.tmp`);
    try {
      await writeFile(tmp, file.content, { encoding: "utf8", flag: "wx" });
      await rename(tmp, target);
    } catch (err) {
      await unlink(tmp).catch(() => {});
      throw err;
    }
  }
}
