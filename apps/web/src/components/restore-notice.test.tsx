import { afterAll, afterEach, beforeAll, beforeEach, expect, mock, test } from "bun:test";
import type { BackupStatus } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { RESTORE_DISMISSED_KEY, RestoreNotice } from "./restore-notice";

afterEach(cleanup);

const offered: BackupStatus = {
  dir: "/b",
  lastBackupAt: "2026-10-30T10:00:00.000Z",
  count: 2,
  error: null,
  restore: { file: "/b/config-2026-10-30.json", exportedAt: "2026-10-30T10:00:00.000Z" },
};

let status: BackupStatus;
let restoreBody: unknown;
let restoreResponse: unknown;
const origFetch = globalThis.fetch;

beforeAll(() => {
  globalThis.fetch = mock(async (url: string, init?: RequestInit) => {
    if (String(url).endsWith("/api/config/backup")) return Response.json(status);
    if (String(url).endsWith("/api/config/restore")) {
      restoreBody = JSON.parse(String(init?.body));
      return Response.json(restoreResponse);
    }
    return Response.json({});
  }) as unknown as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = origFetch;
});
beforeEach(() => {
  localStorage.clear();
  restoreBody = undefined;
  restoreResponse = { services: [], shortcuts: [], settings: {} };
  status = offered;
});

function mount() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <RestoreNotice />
    </QueryClientProvider>,
  );
}

test("shows the offer when restore is set", async () => {
  mount();
  await screen.findByText("Restore");
  expect(screen.getByText("Dismiss")).toBeTruthy();
});

test("renders nothing when there is no restore offer", async () => {
  status = { ...offered, restore: null };
  mount();
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByText("Restore")).toBeNull();
});

test("Restore sends the exact file that was offered", async () => {
  mount();
  fireEvent.click(await screen.findByText("Restore"));
  await waitFor(() => expect(restoreBody).toEqual({ file: "/b/config-2026-10-30.json" }));
});

test("Dismiss hides the notice and is remembered for that file in a new tab", async () => {
  mount();
  fireEvent.click(await screen.findByText("Dismiss"));
  expect(screen.queryByText("Restore")).toBeNull();
  expect(localStorage.getItem(RESTORE_DISMISSED_KEY)).toBe("/b/config-2026-10-30.json");

  cleanup();
  mount(); // a new tab: same localStorage
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByText("Restore")).toBeNull();
});

test("a dismissed older backup does not hide a newer offer", async () => {
  localStorage.setItem(RESTORE_DISMISSED_KEY, "/b/config-old.json");
  mount();
  await screen.findByText("Restore");
});

test("Restore keeps focus while pending: aria-disabled, not disabled, one request only", async () => {
  let release: (r: Response) => void = () => {};
  let restoreCalls = 0;
  const prev = globalThis.fetch;
  globalThis.fetch = mock((url: string) => {
    if (String(url).endsWith("/api/config/restore")) {
      restoreCalls++;
      return new Promise<Response>((r) => {
        release = r;
      });
    }
    return Promise.resolve(Response.json(status));
  }) as unknown as typeof fetch;
  mount();
  const btn = await screen.findByRole("button", { name: "Restore" });
  btn.focus();
  fireEvent.click(btn);
  const busy = await screen.findByRole("button", { name: "Restoring…" });
  expect(busy.hasAttribute("disabled")).toBe(false);
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  expect(document.activeElement).toBe(busy);
  fireEvent.click(busy);
  expect(restoreCalls).toBe(1);
  release(Response.json({ services: [], shortcuts: [], settings: {} }));
  globalThis.fetch = prev;
});

test("after a restore that left out the AI token, the notice says to reconnect it", async () => {
  restoreResponse = {
    services: [],
    shortcuts: [],
    settings: {},
    restoreNotes: ["ai_token_not_restored"],
  };
  mount();
  fireEvent.click(await screen.findByText("Restore"));
  expect(
    await screen.findByText(
      "Reconnect your AI backend in Settings: tokens are never stored in backups",
    ),
  ).toBeTruthy();
  expect(screen.queryByText(/Pick your image folder/)).toBeNull();
});

test("after a restore with a gateway that is not on this Mac, the notice says to set it again", async () => {
  restoreResponse = {
    services: [],
    shortcuts: [],
    settings: {},
    restoreNotes: ["gateway_not_restored"],
  };
  mount();
  fireEvent.click(await screen.findByText("Restore"));
  expect(
    await screen.findByText(
      "Set your AI gateway again in Settings: a backup restores only a gateway on this Mac",
    ),
  ).toBeTruthy();
  expect(screen.queryByText(/Reconnect your AI backend/)).toBeNull();
});

test("after a restore to image mode with no folder, the notice says to pick the folder again", async () => {
  restoreResponse = {
    services: [],
    shortcuts: [],
    settings: { background: { mode: "image" }, wallpapersDir: null },
  };
  mount();
  fireEvent.click(await screen.findByText("Restore"));
  expect(
    await screen.findByText("Pick your image folder again in Settings > Background"),
  ).toBeTruthy();
  expect(screen.queryByText(/Reconnect your AI backend/)).toBeNull();
});

test("a plain restore leaves no follow-up notes", async () => {
  mount();
  fireEvent.click(await screen.findByText("Restore"));
  await waitFor(() => expect(restoreBody).toBeDefined());
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByText("OK")).toBeNull();
});
