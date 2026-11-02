import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { defaultConfigDir, writeFileAtomic } from "./config-store";

/** Longest token the daemon accepts (matches the `PUT /api/ai/token` rule). */
export const AI_TOKEN_MAX = 4096;

/** A token is printable ASCII with no space. Anything else could break the header or smuggle one. */
export const AI_TOKEN_PATTERN = /^[\x21-\x7e]+$/;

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
      if (AI_TOKEN_PATTERN.test(fromFile)) return fromFile;
    } catch {
      // No file (or unreadable): fall back to the env.
    }
    const fromEnv = process.env.PORTYX_AI_TOKEN?.trim();
    return fromEnv && AI_TOKEN_PATTERN.test(fromEnv) ? fromEnv : null;
  }

  /** Write the token atomically, 0600 from creation (temp file, rename). */
  async set(token: string): Promise<void> {
    await writeFileAtomic(this.dir, this.file, `${token}\n`);
  }

  /** Delete the token file. A missing file is fine. The env fallback stays. */
  async clear(): Promise<void> {
    await rm(this.file, { force: true });
  }
}
