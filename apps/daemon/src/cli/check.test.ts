import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCheck } from "./check";

let root: string;
let rice: string;
let out: string[];
let logSpy: ReturnType<typeof spyOn>;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "portyx-check-"));
  rice = join(root, "rice");
  out = [];
  logSpy = spyOn(console, "log").mockImplementation((...args: unknown[]) => {
    out.push(args.join(" "));
  });
});

afterEach(async () => {
  logSpy.mockRestore();
  await rm(root, { recursive: true, force: true });
});

async function widget(id: string, tile: string, manifest = '{"title":"T"}') {
  const dir = join(rice, "widgets", id);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "tile.tsx"), tile);
  await writeFile(join(dir, "widget.json"), manifest);
}

const GOOD = "export default () => <div />;";

test("every widget passes: one ok line each and exit 0", async () => {
  await widget("a", GOOD);
  await widget("b", GOOD);
  expect(await runCheck([], rice)).toBe(0);
  expect(out).toEqual(["ok      a", "ok      b"]);
});

test("one failing widget gives exit 1 and its error, the others still print ok", async () => {
  await widget("a", GOOD);
  await widget("bad", `import _ from "lodash";\nexport default () => <div>{_.x}</div>;`);
  await widget("worse", GOOD, '{"title":"T","oops":1}');
  expect(await runCheck([], rice)).toBe(1);
  expect(out[0]).toBe("ok      a");
  expect(out[1]).toBe(
    'error   bad: tile.tsx: widgets can import only react and portyx (found "lodash")',
  );
  expect(out[2]).toContain('error   worse: widget.json has an unknown key "oops"');
});

test("a folder with an invalid widget name is reported as a failure, hidden folders are not", async () => {
  await widget("good", GOOD);
  await widget("My Widget", GOOD);
  await mkdir(join(rice, "widgets", ".git"), { recursive: true });
  expect(await runCheck([], rice)).toBe(1);
  expect(out).toContain("ok      good");
  expect(out.some((line) => line.startsWith("error   My Widget: not loaded"))).toBe(true);
  expect(out.some((line) => line.includes(".git"))).toBe(false);
});

test("no widgets folder passes with a note", async () => {
  expect(await runCheck([], rice)).toBe(0);
  expect(out).toEqual([`no widgets in ${join(rice, "widgets")}`]);
});

test("a folder with an invalid name is listed once, and a hidden folder is not", async () => {
  await widget("Bad-Name", GOOD);
  await mkdir(join(rice, "widgets", ".cache"), { recursive: true });
  expect(await runCheck([], rice)).toBe(1);
  expect(out).toHaveLength(1);
  expect(out[0]).toStartWith("error   Bad-Name: not loaded, a widget folder name must be");
});

test("a tile that looks like it holds a secret gets a warning and the check still passes", async () => {
  const withKey = `export default () => { const u = "https://api.example.com/v1?apikey=abc123&units=1"; return <div>{u}</div>; };`;
  const withAuth = `const h = { Authorization: "Bearer abcdefghij0123" };\nexport default () => <div>{String(h)}</div>;`;
  const withConst = `const token = "abcdefghij0123456789";\nexport default () => <div>{token}</div>;`;
  await widget("a", withKey);
  await widget("b", withAuth);
  await widget("c", withConst);
  await widget("d", GOOD);
  expect(await runCheck([], rice)).toBe(0);
  const warns = out.filter((line) => line.startsWith("warn    "));
  expect(warns.map((line) => line.split(":")[0])).toEqual(["warn    a", "warn    b", "warn    c"]);
  expect(out).toContain("ok      d");
  expect(out.filter((line) => line.startsWith("error"))).toEqual([]);
});

test("JSX key props and plain words do not raise a secret warning", async () => {
  await widget(
    "list",
    `const rows = ["a", "b"];\nexport default () => <ul>{rows.map((r) => <li key={r} data-key="x">{r}</li>)}</ul>;`,
  );
  expect(await runCheck([], rice)).toBe(0);
  expect(out).toEqual(["ok      list"]);
});

test("with widgets off, check says so and exits 0 even with a broken widget", async () => {
  await widget("bad", `import _ from "lodash";\nexport default () => <div>{_.x}</div>;`);
  expect(await runCheck([], rice, { PORTYX_WIDGETS: "off" })).toBe(0);
  expect(out).toHaveLength(1);
  expect(out[0]).toContain("widgets are off on this Mac (PORTYX_WIDGETS=off)");
});
