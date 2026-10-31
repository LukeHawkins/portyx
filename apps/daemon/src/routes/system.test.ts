import { expect, test } from "bun:test";
import { createApp } from "@daemon/app";
import { ConfigStore, EventBus } from "@daemon/services";
import type { ChooseFolderResponse } from "@shared";
import type { SpawnFn } from "./system";

function appWith(spawn: SpawnFn, dialogTimeoutMs?: number) {
  return createApp(new ConfigStore("/nonexistent-portyx-test"), new EventBus(), {
    spawn,
    dialogTimeoutMs,
  });
}

const post = (app: ReturnType<typeof appWith>, headers: Record<string, string> = {}) =>
  app.request("/api/system/choose-folder", { method: "POST", headers });

test("returns the chosen folder without its trailing slash and runs the expected script", async () => {
  let seen: string[] = [];
  const app = appWith(async (cmd) => {
    seen = cmd;
    return { code: 0, stdout: "/Users/me/Pictures/\n", stderr: "" };
  });
  const res = await post(app);
  expect(res.status).toBe(200);
  expect((await res.json()) as ChooseFolderResponse).toEqual({ path: "/Users/me/Pictures" });
  expect(seen[0]).toBe("osascript");
  expect(seen[2]).toContain("choose folder");
});

test("a user cancel (-128) returns path null", async () => {
  const app = appWith(async () => ({
    code: 1,
    stdout: "",
    stderr: "execution error: User canceled. (-128)",
  }));
  const res = await post(app);
  expect(res.status).toBe(200);
  expect((await res.json()) as ChooseFolderResponse).toEqual({ path: null });
});

test("any other failure returns 500 with a short error", async () => {
  const failed = appWith(async () => ({ code: 1, stdout: "", stderr: "boom (-1743)" }));
  const res = await post(failed);
  expect(res.status).toBe(500);
  expect(((await res.json()) as { error: string }).error).toBeString();
  const threw = appWith(async () => {
    throw new Error("spawn ENOENT");
  });
  expect((await post(threw)).status).toBe(500);
  const junk = appWith(async () => ({ code: 0, stdout: "relative\n", stderr: "" }));
  expect((await post(junk)).status).toBe(500);
});

test("a foreign Origin gets 403 and never spawns", async () => {
  let spawned = false;
  const app = appWith(async () => {
    spawned = true;
    return { code: 0, stdout: "/x\n", stderr: "" };
  });
  const res = await post(app, { origin: "https://evil.example" });
  expect(res.status).toBe(403);
  expect(spawned).toBe(false);
  expect((await post(app, { origin: "http://localhost:37293" })).status).toBe(200);
});

test("the dialog is killed after the timeout and returns path null", async () => {
  let aborted = false;
  const app = appWith(
    (_cmd, signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => {
          aborted = true;
          reject(new Error("killed"));
        });
      }),
    20,
  );
  const res = await post(app);
  expect(res.status).toBe(200);
  expect((await res.json()) as ChooseFolderResponse).toEqual({ path: null });
  expect(aborted).toBe(true);
});

test("a second request while a dialog is open gets 409, and a later one works", async () => {
  let finish: (r: { code: number; stdout: string; stderr: string }) => void = () => {};
  let calls = 0;
  const app = appWith(() => {
    calls++;
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  const first = post(app);
  await Bun.sleep(5);
  const second = await post(app);
  expect(second.status).toBe(409);
  const body = (await second.json()) as { error: string; code: string };
  expect(body.code).toBe("dialog_open");
  expect(body.error).toBeString();
  expect(calls).toBe(1);
  finish({ code: 0, stdout: "/a/b/\n", stderr: "" });
  expect(((await (await first).json()) as ChooseFolderResponse).path).toBe("/a/b");
  const third = post(app);
  await Bun.sleep(5);
  finish({ code: 0, stdout: "/c\n", stderr: "" });
  expect((await third).status).toBe(200);
});

test("the idle timeout is lifted for the request when Bun's server is present", async () => {
  const seen: number[] = [];
  const app = appWith(async () => ({ code: 0, stdout: "/x\n", stderr: "" }));
  const server = { timeout: (_req: Request, s: number) => seen.push(s) };
  const res = await app.request("/api/system/choose-folder", { method: "POST" }, { server });
  expect(res.status).toBe(200);
  expect(seen).toEqual([0]);
});
