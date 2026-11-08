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
