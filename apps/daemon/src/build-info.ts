/**
 * What the compiled `portyx` binary embeds: its version and the built SPA.
 *
 * `ops/build-binary.ts` generates an entry file that calls `registerBuild()` with
 * the version and a manifest of the SPA files (embedded with `with { type: "file" }`)
 * BEFORE it loads the daemon. A source run (`bun run src/index.ts`) never registers,
 * so `embeddedSpa()` is null and the daemon serves the SPA from disk as before.
 */

/** Relative SPA path (`index.html`, `assets/index-abc.js`) to a readable path inside the binary. */
export type EmbeddedSpa = Readonly<Record<string, string>>;

export interface BuildInfo {
  /** Release version (`1.2.3`), or `dev` for a source run. */
  version: string;
  /** Short git commit the binary was built from, or null when unknown. */
  commit: string | null;
  /** True inside a compiled binary (set by the generated entry). */
  compiled: boolean;
}

interface Registration {
  version: string;
  commit: string | null;
  spa: EmbeddedSpa | null;
}

let registered: Registration | null = null;

/** Called once by the generated binary entry, before the daemon modules load. Tests pass null to reset. */
export function registerBuild(registration: Registration | null): void {
  registered = registration;
}

/** Version and origin of the running build. */
export function buildInfo(): BuildInfo {
  if (!registered) return { version: "dev", commit: null, compiled: false };
  return { version: registered.version, commit: registered.commit, compiled: true };
}

/** The SPA manifest embedded in the binary, or null for a source run. */
export function embeddedSpa(): EmbeddedSpa | null {
  const spa = registered?.spa;
  return spa?.["index.html"] ? spa : null;
}
