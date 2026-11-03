import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const OPS = join(import.meta.dir, "../../../ops");
const INSTALL = join(OPS, "install.sh");

let tmp: string;

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "portyx-render-"));
});

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

/** Source install.sh (main does not run) and call `render_plist` with the given env. */
async function render(template: string, env: Record<string, string>, loose = false) {
  const src = join(tmp, "in.plist");
  const dst = join(tmp, "out", "out.plist");
  await mkdir(join(tmp, "out"), { recursive: true });
  await writeFile(src, template);
  const proc = Bun.spawn(
    [
      "/bin/bash",
      "-c",
      `${loose ? "umask 000;" : ""} source "$1"; render_plist "$2" "$3"`,
      "x",
      INSTALL,
      src,
      dst,
    ],
    { env: { PATH: "/usr/bin:/bin", ...env }, stdout: "pipe", stderr: "pipe" },
  );
  const code = await proc.exited;
  return { code, dst, stderr: await new Response(proc.stderr).text() };
}

test("sourcing install.sh does not run the installer", async () => {
  const proc = Bun.spawn(["/bin/bash", "-c", 'source "$1"; echo sourced', "x", INSTALL], {
    env: { PATH: "/usr/bin:/bin", HOME: tmp },
    stdout: "pipe",
    stderr: "pipe",
  });
  expect((await new Response(proc.stdout).text()).trim()).toBe("sourced");
  expect(await proc.exited).toBe(0);
});

test("a path with & and a space renders literally, XML-escaped", async () => {
  const path = "/tmp/A & B | C \\ D <x> dir";
  const { code, dst } = await render("<string>__WORKDIR__/apps</string>\n", { PX_WORKDIR: path });
  expect(code).toBe(0);
  expect(await readFile(dst, "utf8")).toBe(
    "<string>/tmp/A &amp; B | C \\ D &lt;x&gt; dir/apps</string>\n",
  );
});

test("a token with & | \\ < renders literally, and the plist is 0600 even under umask 000", async () => {
  const token = "t&k|en\\with<odd>&amp;";
  const { code, dst } = await render(
    "<string>__LLM_GATEWAY_TOKEN__</string>",
    {
      PX_LLM_GATEWAY_TOKEN: token,
    },
    true,
  );
  expect(code).toBe(0);
  expect(await readFile(dst, "utf8")).toBe("<string>t&amp;k|en\\with&lt;odd&gt;&amp;amp;</string>");
  expect((await stat(dst)).mode & 0o777).toBe(0o600);
});

test("a value is not re-expanded and an unknown placeholder stays", async () => {
  const { dst } = await render("__A__ __B__ __UNKNOWN__", { PX_A: "__B__", PX_B: "b" });
  expect(await readFile(dst, "utf8")).toBe("__B__ b __UNKNOWN__");
});

test("the real templates render with no placeholder left for the known keys", async () => {
  const env = {
    PX_BIN: "/Users/a b/portyx & co/bin/portyx",
    PX_WORKDIR: "/Users/a b/portyx & co",
    PX_HOME: "/Users/a b",
    PX_WALLPAPERS_DIR: "",
    PX_PORTYX_BACKUP_DIR: "",
    PX_CLAUDE_DIR: "/c",
    PX_CLAUDE_MODEL: "sonnet",
    PX_LLM_GATEWAY_TOKEN: "tok&en",
  };
  for (const name of ["daemon", "gateway"]) {
    const template = await readFile(
      join(OPS, `launchd/eu.lukehawkins.portyx.${name}.plist`),
      "utf8",
    );
    const { code, dst } = await render(template, env);
    expect(code).toBe(0);
    const out = await readFile(dst, "utf8");
    expect(out).not.toMatch(/__[A-Z_]+__/);
    expect(out).toContain("portyx &amp; co");
  }
});

test("the daemon plist runs the compiled binary with no bun, repo folder or SPA path", async () => {
  const template = await readFile(join(OPS, "launchd/eu.lukehawkins.portyx.daemon.plist"), "utf8");
  const { dst } = await render(template, {
    PX_BIN: "/Users/a/.local/bin/portyx",
    PX_HOME: "/Users/a",
    PX_WALLPAPERS_DIR: "",
    PX_PORTYX_BACKUP_DIR: "",
  });
  const out = await readFile(dst, "utf8");
  expect(out).toMatch(
    /<key>ProgramArguments<\/key>\s*<array>\s*<string>\/Users\/a\/\.local\/bin\/portyx<\/string>\s*<string>serve<\/string>\s*<\/array>/,
  );
  expect(out).not.toMatch(/bun|src\/index\.ts|PORTYX_WEB_DIST|ProcessType|__WORKDIR__/);
  expect(out).toContain("<string>/Users/a</string>");
  expect(out).toContain("/opt/homebrew/bin");
  expect(out).toContain("<key>DAEMON_PORT</key>");
  expect(out).toContain("<key>RunAtLoad</key>");
  expect(out).toContain("<key>KeepAlive</key>");
});

test("install.sh passes the token by environment, never on a command line", async () => {
  const text = await readFile(INSTALL, "utf8");
  expect(text).toContain("PX_LLM_GATEWAY_TOKEN=");
  expect(text).not.toMatch(/sed -e [^\n]*__LLM_GATEWAY_TOKEN__/);
  expect(text).not.toContain("TOKEN_ESC");
  expect(text).toMatch(/umask 077/);
});

test("install.sh --dry-run prints the plist path and changes nothing", async () => {
  const home = join(tmp, "home");
  await mkdir(home, { recursive: true });
  const proc = Bun.spawn(["/bin/bash", INSTALL, "--dry-run"], {
    env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: home },
    stdout: "pipe",
    stderr: "pipe",
  });
  const code = await proc.exited;
  const out = await new Response(proc.stdout).text();
  expect(code).toBe(0);
  expect(out).toContain(join(home, "Library/LaunchAgents/eu.lukehawkins.portyx.daemon.plist"));
  expect(out).toContain("bun run build:binary");
  expect(out).toContain(join(home, ".local/bin/portyx"));
  expect(out).not.toMatch(/[\u2013\u2014]/);
  expect(out).not.toContain("warning:");
  await expect(stat(join(home, "Library"))).rejects.toThrow();
});
