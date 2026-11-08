import { afterAll } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Test preload (apps/daemon/bunfig.toml). A store built with its defaults reads the user's real
 * folders: `createApp` and the module-level stores use `PORTYX_RICE_DIR`, `PORTYX_CONFIG_DIR` and
 * `PORTYX_CACHE_DIR`. Each one that the caller has not set points at a new temporary folder, so a
 * test never touches `~/.config/portyx`, `~/Library/Application Support/portyx` or the cache.
 * A test that needs a specific folder still passes it to the store or sets the variable itself.
 */
const root = mkdtempSync(join(tmpdir(), "portyx-daemon-test-"));
for (const name of ["PORTYX_RICE_DIR", "PORTYX_CONFIG_DIR", "PORTYX_CACHE_DIR"] as const) {
  if (!process.env[name])
    process.env[name] = join(root, name.slice("PORTYX_".length).toLowerCase());
}
afterAll(() => rmSync(root, { recursive: true, force: true }));
