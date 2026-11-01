import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { defaultConfigDir } from "./config-store";

/** Longest token the daemon accepts (matches the `PUT /api/ai/token` rule). */
export const AI_TOKEN_MAX = 4096;

/**
 * The AI gateway bearer token. It lives in `<config dir>/ai-token` (mode 0600), kept
 * out of `config.json`, exports and backups. The env `PORTYX_AI_TOKEN` is the
 * fallback when no file exists. Nothing here logs the token, and no error message
 * carries it.
 */
export class AiTokenStore {
  private readonly dir: string;
  private readonly file: string;

  constructor(dir: string = defaultConfigDir()) {
    this.dir = dir;
    this.file = join(dir, "ai-token");
  }

  /** The stored token (file first, then env), or `null` when none is set. */
  async get(): Promise<string | null> {
    try {
      const fromFile = (await readFile(this.file, "utf8")).trim();
      if (fromFile) return fromFile;
    } catch {
      // No file (or unreadable): fall back to the env.
    }
    const fromEnv = process.env.PORTYX_AI_TOKEN?.trim();
    return fromEnv ? fromEnv : null;
  }

  /** Write the token atomically with mode 0600 (temp file, chmod, rename). */
  async set(token: string): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const tmp = `${this.file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    try {
      await writeFile(tmp, `${token}\n`, { encoding: "utf8", mode: 0o600 });
      await chmod(tmp, 0o600);
      await rename(tmp, this.file);
    } catch (err) {
      await rm(tmp, { force: true });
      throw err;
    }
  }

  /** Delete the token file. A missing file is fine. The env fallback stays. */
  async clear(): Promise<void> {
    await rm(this.file, { force: true });
  }
}
