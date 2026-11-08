import { expect, test } from "bun:test";
import { type Check, type DoctorDeps, doctorExitCode, formatChecks, runDoctor } from "./doctor";

const HOME = "/home/test";

/** Fake deps: `paths` maps a path to its kind; anything else does not exist. */
function deps(overrides: Partial<DoctorDeps> & { paths?: Record<string, "dir" | "file"> }) {
  const paths = overrides.paths ?? {};
  return {
    env: {},
    home: HOME,
    which: () => "/opt/homebrew/bin/media-control",
    pathKind: async (path: string) => paths[path] ?? null,
    probePort: async () => "portyx" as const,
    spawn: async () => ({ code: 0, stdout: "http://localhost:5050\n" }),
    ...overrides,
  } satisfies DoctorDeps;
}

const byName = (checks: Check[], name: string) => checks.find((check) => check.name === name);

test("a healthy install passes every check with exit code 0", async () => {
  const data = `${HOME}/Library/Application Support/portyx`;
  const rice = `${HOME}/.config/portyx`;
  const checks = await runDoctor(
    5050,
    deps({
      paths: {
        [data]: "dir",
        [`${data}/config.json`]: "file",
        [rice]: "dir",
        [`${rice}/theme.css`]: "file",
      },
    }),
  );
  expect(checks.map((check) => check.status)).toEqual(["ok", "ok", "ok", "ok", "ok", "ok"]);
  expect(byName(checks, "data folder")?.detail).toContain("config.json present");
  expect(byName(checks, "rice folder")?.detail).toContain("theme.css present");
  expect(byName(checks, "Safari")?.detail).toBe("homepage: http://localhost:5050");
  expect(doctorExitCode(checks)).toBe(0);
});

test("the env overrides pick the data and rice folders", async () => {
  const checks = await runDoctor(
    5099,
    deps({
      env: { PORTYX_CONFIG_DIR: "/tmp/cfg", PORTYX_RICE_DIR: "/tmp/rice" },
      paths: { "/tmp/cfg": "dir", "/tmp/rice": "dir" },
    }),
  );
  expect(byName(checks, "data folder")?.detail).toBe("/tmp/cfg (no config.json yet)");
  expect(byName(checks, "rice folder")?.detail).toBe("/tmp/rice (no theme.css)");
});

test("a fresh machine warns but does not fail", async () => {
  const checks = await runDoctor(
    5050,
    deps({ which: () => null, probePort: async () => "free" as const }),
  );
  expect(byName(checks, "media-control")?.status).toBe("warn");
  expect(byName(checks, "media-control")?.hint).toBe("brew install media-control");
  expect(byName(checks, "data folder")?.status).toBe("warn");
  // The rice folder is optional: missing is fine.
  expect(byName(checks, "rice folder")?.status).toBe("ok");
  expect(byName(checks, "port")?.hint).toBe("brew services start portyx");
  expect(doctorExitCode(checks)).toBe(0);
});

test("another program on the port, or a file where a folder belongs, fails", async () => {
  const checks = await runDoctor(
    5050,
    deps({
      env: { PORTYX_CONFIG_DIR: "/tmp/cfg" },
      paths: { "/tmp/cfg": "file" },
      probePort: async () => "other" as const,
    }),
  );
  expect(byName(checks, "port")?.status).toBe("fail");
  expect(byName(checks, "data folder")?.status).toBe("fail");
  expect(doctorExitCode(checks)).toBe(1);
});

test("formatChecks prints one aligned line per check plus its hint", () => {
  const text = formatChecks([
    { name: "port", status: "warn", detail: "nothing listens on :5050", hint: "start it" },
    { name: "media-control", status: "ok", detail: "/bin/mc" },
  ]);
  expect(text.split("\n")).toEqual([
    "! port           nothing listens on :5050",
    "                 → start it",
    "✓ media-control  /bin/mc",
  ]);
});

test("Safari is ok only when the HomePage preference equals the portyx URL", async () => {
  const seen: string[][] = [];
  const checks = await runDoctor(
    5050,
    deps({
      spawn: async (command) => {
        seen.push(command);
        return { code: 0, stdout: "http://localhost:5050\n" };
      },
    }),
  );
  expect(seen[0]).toEqual(["/usr/bin/defaults", "read", "com.apple.Safari", "HomePage"]);
  expect(byName(checks, "Safari")?.status).toBe("ok");
});

test("Safari is ok with a trailing slash or 127.0.0.1", async () => {
  for (const stdout of ["http://localhost:5050/\n", "http://127.0.0.1:5050/\n"]) {
    const checks = await runDoctor(5050, deps({ spawn: async () => ({ code: 0, stdout }) }));
    expect(byName(checks, "Safari")?.status).toBe("ok");
  }
});

test("Safari warns, never ok, when the preference is another URL, unset or unreadable", async () => {
  const cases = [
    { code: 0, stdout: "https://example.com\n", detail: "https://example.com" },
    { code: 1, stdout: "", detail: "not set" },
    { code: null, stdout: "", detail: "could not check" },
    { code: 255, stdout: "", detail: "could not check" },
  ];
  for (const c of cases) {
    const checks = await runDoctor(
      5050,
      deps({ spawn: async () => ({ code: c.code, stdout: c.stdout }) }),
    );
    const safari = byName(checks, "Safari");
    expect(safari?.status).toBe("warn");
    expect(safari?.detail).toContain(c.detail);
    expect(safari?.hint).toContain("Safari > Settings");
  }
  const thrown = await runDoctor(
    5050,
    deps({ spawn: async () => Promise.reject(new Error("sandbox")) }),
  );
  expect(byName(thrown, "Safari")?.detail).toContain("could not check");
});

test("doctor lists the widgets state: on by default, off with PORTYX_WIDGETS", async () => {
  const on = await runDoctor(5050, deps({}));
  expect(byName(on, "widgets")).toMatchObject({ status: "ok", detail: "on" });
  for (const value of ["off", "0", "FALSE"]) {
    const off = await runDoctor(5050, deps({ env: { PORTYX_WIDGETS: value } }));
    expect(byName(off, "widgets")?.detail).toContain("off on this Mac (PORTYX_WIDGETS=off)");
    expect(byName(off, "widgets")?.status).toBe("ok");
  }
});
