import { afterEach, beforeEach, expect, test } from "bun:test";
import type { PortyxConfig, UpdateState } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UpdateNotice } from "@web/components/update-notice";

const origFetch = globalThis.fetch;
const origClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
let state: UpdateState;
let settings: Partial<PortyxConfig["settings"]>;
let patches: unknown[];
let updateRequests: number;

beforeEach(() => {
  patches = [];
  updateRequests = 0;
  settings = { onboarded: true };
  state = {
    current: "0.1.0",
    latest: "0.1.1",
    available: true,
    url: "https://github.com/LukeHawkins/portyx/releases/tag/v0.1.1",
    checkedAt: "2026-11-30T10:00:00.000Z",
  };
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const config = () => ({ services: [], shortcuts: [], settings });
    if (String(url).endsWith("/api/update")) {
      updateRequests++;
      return new Response(JSON.stringify(state));
    }
    if (init?.method === "PATCH") {
      const body = JSON.parse(String(init.body));
      patches.push(body);
      settings = { ...settings, ...body };
    }
    return new Response(JSON.stringify(config()));
  }) as unknown as typeof fetch;
});
afterEach(() => {
  cleanup();
  globalThis.fetch = origFetch;
  if (origClipboard) Object.defineProperty(navigator, "clipboard", origClipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
});

function mount() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <UpdateNotice />
    </QueryClientProvider>,
  );
}

test("shows the version, the command and a safe release link when an update is available", async () => {
  mount();
  const notice = await screen.findByRole("status");
  expect(notice.textContent).toContain("portyx 0.1.1 is out.");
  expect(notice.textContent).toContain("portyx update");
  const link = screen.getByRole("link", { name: /What's new/ });
  expect(link.getAttribute("href")).toBe(
    "https://github.com/LukeHawkins/portyx/releases/tag/v0.1.1",
  );
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  expect(updateRequests).toBe(1);
});

test("stays hidden when no update is available", async () => {
  state = { ...state, available: false, latest: "0.1.0" };
  mount();
  await waitFor(() => expect(updateRequests).toBe(1));
  await Bun.sleep(20);
  expect(screen.queryByRole("status")).toBeNull();
});

test("stays hidden for the dismissed version, the off switch and the welcome card", async () => {
  for (const hidden of [
    { dismissedUpdate: "0.1.1" },
    { updateCheck: false },
    { onboarded: false },
  ]) {
    settings = { onboarded: true, ...hidden };
    mount();
    await waitFor(() => expect(updateRequests).toBeGreaterThan(0));
    await Bun.sleep(20);
    expect(screen.queryByRole("status")).toBeNull();
    cleanup();
  }
});

test("a newer version than the dismissed one shows again", async () => {
  settings = { onboarded: true, dismissedUpdate: "0.1.0" };
  mount();
  expect(await screen.findByRole("status")).toBeTruthy();
});

test("the close button saves dismissedUpdate and hides the notice", async () => {
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Dismiss update notice" }));
  await waitFor(() => expect(patches).toEqual([{ dismissedUpdate: "0.1.1" }]));
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
});

test("the copy button copies the update command", async () => {
  const written: string[] = [];
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (t: string) => void written.push(t) },
  });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Copy update command" }));
  await waitFor(() => expect(written).toEqual(["portyx update"]));
  expect(await screen.findByRole("button", { name: "Copied" })).toBeTruthy();
});

test("a refused clipboard selects the command text instead", async () => {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: async () => {
        throw new Error("denied");
      },
    },
  });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Copy update command" }));
  await waitFor(() => expect(window.getSelection()?.toString()).toBe("portyx update"));
});
