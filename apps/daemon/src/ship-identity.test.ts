import { expect, test } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Phase 15 guard: the code that ships in the Homebrew binary (daemon, shared types,
 * SPA) must not depend on one user's machine. The launchd label prefix and home
 * paths belong to the source installer (`ops/`), never to shipped code. The author
 * credit in the UI is fine; a user's identity or paths are not.
 */
const REPO = join(import.meta.dir, "..", "..", "..");
const SHIPPED = ["apps/daemon/src", "packages/shared/src", "apps/web/src"];
const FORBIDDEN: { label: string; pattern: RegExp }[] = [
  { label: "launchd label prefix", pattern: /eu\.lukehawkins/ },
  { label: "user name in a path", pattern: /l\.hawkins/ },
  // `/Users/you/...` is the documented placeholder.
  { label: "hardcoded home path", pattern: /\/Users\/(?!you\/)[A-Za-z]/ },
];
const isTest = (name: string) => /\.test\.tsx?$|test-setup\.ts$/.test(name);

async function shippedFiles(): Promise<string[]> {
  const files: string[] = [];
  for (const dir of SHIPPED) {
    const entries = await readdir(join(REPO, dir), { recursive: true, withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile() && /\.(ts|tsx|css|html)$/.test(entry.name) && !isTest(entry.name)) {
        files.push(join(entry.parentPath, entry.name));
      }
    }
  }
  return files;
}

test("shipped code holds no machine-specific identity", async () => {
  const files = await shippedFiles();
  expect(files.length).toBeGreaterThan(50);
  const hits: string[] = [];
  for (const file of files) {
    const text = await readFile(file, "utf8");
    for (const { label, pattern } of FORBIDDEN) {
      if (pattern.test(text)) hits.push(`${file.slice(REPO.length + 1)}: ${label}`);
    }
  }
  expect(hits).toEqual([]);
});
