import { expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(import.meta.dir, "../../../ops/uninstall.sh");

/** Run `uninstall.sh --dry-run --purge` against a temp HOME. Never deletes anything. */
async function dryRun(env: Record<string, string>, home: string): Promise<string> {
  const proc = Bun.spawn(["bash", SCRIPT, "--dry-run", "--purge"], {
    env: { PATH: process.env.PATH ?? "", HOME: home, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const out = await new Response(proc.stdout).text();
  await proc.exited;
  return out;
}

test("--purge lists only absolute portyx-named folders and skips the rest with a note", async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), "portyx-uninstall-")));
  try {
    const good = join(home, "my-portyx-data");
    const bad = join(home, "Documents");
    await mkdir(good);
    await mkdir(bad);
    const out = await dryRun(
      { PORTYX_CONFIG_DIR: good, PORTYX_RICE_DIR: bad, PORTYX_CACHE_DIR: home },
      home,
    );
    const purge = out.slice(out.indexOf("Will ALSO delete"), out.indexOf("Skipped"));
    expect(purge).toContain(good);
    expect(purge).not.toContain(bad);
    expect(out).toContain(
      `Skipped (not an absolute path named portyx, so it is never deleted): ${bad}`,
    );
    expect(out).toContain(`never deleted): ${home}`);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("a relative PORTYX path is skipped", async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), "portyx-uninstall-")));
  try {
    await mkdir(join(home, "portyx-rel"));
    const proc = Bun.spawn(["bash", SCRIPT, "--dry-run", "--purge"], {
      cwd: home,
      env: { PATH: process.env.PATH ?? "", HOME: home, PORTYX_CONFIG_DIR: "portyx-rel" },
      stdout: "pipe",
    });
    const out = await new Response(proc.stdout).text();
    await proc.exited;
    expect(out).toContain("never deleted): portyx-rel");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("a symlink with a trailing slash is skipped, never listed for deletion", async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), "portyx-uninstall-")));
  try {
    const target = join(home, "precious");
    await mkdir(target);
    const link = join(home, "my-portyx-link");
    await symlink(target, link);
    const out = await dryRun({ PORTYX_CONFIG_DIR: `${link}//` }, home);
    const purge = out.slice(out.indexOf("Will ALSO delete"));
    expect(purge).not.toContain(`${link}/`);
    expect(purge).not.toContain(target);
    expect(out).toContain("is a symlink");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("a trailing slash is stripped and the same folder is listed once", async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), "portyx-uninstall-")));
  try {
    const dir = join(home, "my-portyx-data");
    await mkdir(dir);
    const out = await dryRun({ PORTYX_CONFIG_DIR: `${dir}/`, PORTYX_RICE_DIR: dir }, home);
    expect(out.split(`  ${dir}\n`).length - 1).toBe(1);
    expect(out).not.toContain(`${dir}/`);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("the installed binary is listed only when `version` prints a line that starts with portyx", async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), "portyx-uninstall-")));
  try {
    const binDir = join(home, ".local/bin");
    await mkdir(binDir, { recursive: true });
    const bin = join(binDir, "portyx");
    await writeFile(bin, "#!/bin/sh\necho 'other tool 1.0'\n");
    await chmod(bin, 0o755);
    let out = await dryRun({}, home);
    expect(out).not.toContain(`  ${bin}\n`);
    expect(out).toContain("is not a portyx binary");
    await writeFile(bin, "#!/bin/sh\necho 'portyx 1.2.3 (abc)'\n");
    await chmod(bin, 0o755);
    out = await dryRun({}, home);
    expect(out).toContain(`  ${bin}\n`);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
